// Spielt die App durch wie ein Mensch: tippen, eintragen, üben, sichern, ohne Internet öffnen.
// Aufruf: npm run e2e            alle Tests
//         npm run e2e -- Tempo   nur Tests, in deren Namen „Tempo“ vorkommt
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { build } from '../tools/build-sw.mjs';
import { PHONES, appDir, finish, open, startServer } from './helpers.mjs';

const tests = [];
const test = (name, run) => tests.push({ name, run });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const song = (data, title) => data.songs.find((s) => s.title === title);
const short = (s) => s.sections.map((x) => x.steps.map((st) => (st.notes.map((n) => `${n.m}${n.h}${n.f ?? ''}`).join('+') || '-') + (st.len ? `*${st.len}` : '')).join(' ')).join(' | ');

/** Ein sauberer Durchgang beim Warten: so oft „Weiter“, bis die Frage kommt. */
async function playThrough(app, answer = 'Ja') {
  for (let i = 0; i < 60 && !(await app.has('Ohne Fehler geschafft?')); i++) await app.tap('Weiter');
  await app.tap(answer);
}

test('In Safari kommt zuerst der Hinweis auf den Home-Bildschirm', async () => {
  const app = await open({ standalone: false });
  await app.sees('Leg die App zuerst auf den Home-Bildschirm');
  await app.tap('Trotzdem in Safari ansehen');
  await app.sees('Du bist in Safari');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Vom Home-Bildschirm geht es direkt los, Speicher wird angefragt, Lieder bleiben nach Neustart', async () => {
  const app = await open({ init: () => {
    window.asked = 0;
    navigator.storage.persist = async () => { window.asked += 1; return true; };
    navigator.storage.persisted = async () => window.asked > 0;
  } });
  await app.sees('Alle meine Entchen');
  assert.equal(await app.has('Du bist in Safari'), false);
  assert.equal(await app.page.evaluate(() => window.asked), 1);
  await app.newSong('Bleibt da');
  await app.keys(60);
  await app.tap('Speichern');
  await app.page.reload();
  await app.sees('Bleibt da');
  assert.equal(await app.page.locator('.song').count(), 3);
  await app.tap('Einstellungen');
  await app.sees('iOS löscht deine Lieder nicht von allein.');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Gespeichertes bleibt, auch wenn die App im selben Moment zugeht', async () => {
  const app = await open();
  for (let round = 0; round < 8; round++) {
    await Promise.all([app.page.waitForNavigation(), app.page.evaluate(async (round) => {
      const { store } = await import('/js/store.js');
      for (let i = 0; i < 12; i++) store.saveProgress(`probe-${round}-${i}`, { 'r-1': { streak: 1, done: false, last: 1 } });
      location.reload();
    }, round).catch(() => {})]);
    await app.sees('Meine Lieder');
    const there = await app.page.evaluate(async (round) => {
      const { store } = await import('/js/store.js');
      return Array.from({ length: 12 }, (_, i) => store.progress.has(`probe-${round}-${i}`)).filter(Boolean).length;
    }, round);
    assert.equal(there, 12, `Runde ${round + 1}`);
  }
  await app.close();
});

test('Speicher voll: Die App sagt Bescheid und holt es beim nächsten Speichern nach', async () => {
  const app = await open({ init: () => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (...args) {
      if (window.full) throw new DOMException('voll', 'QuotaExceededError');
      return put.apply(this, args);
    };
  } });
  await app.newSong('Voll');
  await app.page.evaluate(() => { window.full = true; });
  await app.keys(60);
  await app.tap('Speichern');
  await app.sees('Das ließ sich nicht speichern.');
  await app.keys(62);
  await app.tap('Speichern');
  await pause(100);
  assert.equal(short(song(await app.saved(), 'Voll')), '');
  await app.page.evaluate(() => { window.full = false; });
  await app.keys(64);
  await app.tap('Speichern');
  await pause(100);
  assert.equal(short(song(await app.saved(), 'Voll')), '60r 62r 64r');
  assert.equal(app.errors.length, 2, 'nur die zwei erwarteten Fehler');
  await app.close();
});

test('Lied eintragen: Akkord mit mehreren Fingern, beide Hände, Finger, Länge, Pause', async () => {
  const app = await open();
  await app.newSong('Neu');
  await app.sees('Tipp unten eine Taste an');
  // Drei Finger gleichzeitig
  await app.keys(60, 64, 67);
  assert.deepEqual(await app.lit(), ['60r', '64r', '67r']);
  await app.tap('5'); // der zuletzt getippte Ton bekommt den Finger
  await app.keys(60); // schon gewählt: nur für den Finger auswählen
  await app.tap('1');
  assert.deepEqual(await app.lit(), ['60r1', '64r', '67r5']);
  await app.tap('Links');
  await app.keys(36);
  await app.tap('Speichern');
  // Zweiter Schritt: falsche Taste antippen und wieder wegnehmen, Länge wählen
  await app.tap('Rechts');
  await app.keys(62);
  await app.keys(65);
  await app.keys(65);
  await app.page.locator('.length').tap();
  await app.page.getByRole('button', { name: /^½/ }).tap();
  await app.tap('Speichern');
  await app.tap('Pause'); // behält die Länge
  assert.equal(short(song(await app.saved(), 'Neu')), '36l+60r1+64r+67r5 62r*0.5 -*0.5');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Nach acht Schlägen beginnt ein neuer Abschnitt', async () => {
  const app = await open();
  await app.newSong('Lang');
  for (let i = 0; i < 9; i++) {
    await app.keys(60 + (i % 3) * 2);
    await app.tap('Speichern');
  }
  const { sections } = song(await app.saved(), 'Lang');
  assert.deepEqual(sections.map((s) => s.steps.length), [8, 1]);
  await app.close();
});

test('Schritte ändern, verschieben, kopieren, löschen, einfügen, rückgängig', async () => {
  const app = await open();
  await app.newSong('Umbau');
  for (const m of [60, 62, 64]) {
    await app.keys(m);
    await app.tap('Speichern');
  }
  const card = (n) => app.page.locator('.step:not(.new)').nth(n - 1);
  const now = async () => short(song(await app.saved(), 'Umbau'));

  await card(1).tap();
  await app.tap('Schritt nach hinten schieben');
  assert.equal(await now(), '62r 60r 64r');
  await app.tap('Schritt nach vorn schieben');
  assert.equal(await now(), '60r 62r 64r');
  await app.tap('Kopieren');
  assert.equal(await now(), '60r 60r 62r 64r');
  await app.tap('Schritt löschen');
  assert.equal(await now(), '60r 62r 64r');
  await app.tap('Rückgängig');
  assert.equal(await now(), '60r 60r 62r 64r');
  await app.tap('Rückgängig');
  assert.equal(await now(), '60r 62r 64r');

  await card(2).tap();
  await app.keys(62); // auswählen
  await app.tap('2');
  await app.keys(65); // Ton dazu
  assert.equal(await now(), '60r 62r2+65r 64r');
  await app.tap('Hand tauschen');
  assert.equal(await now(), '60r 62l2+65l 64r');
  await app.tap('Neuer Abschnitt');
  assert.equal(await now(), '60r | 62l2+65l 64r');
  await app.tap('Einfügen');
  await app.tap('Rechts');
  await app.keys(72);
  await app.tap('Speichern');
  await app.keys(74);
  await app.tap('Speichern');
  assert.equal(await now(), '60r | 62l2+65l 72r 74r 64r');

  await app.page.locator('.group').nth(1).tap();
  await app.tap('Mit Abschnitt 1 verbinden');
  assert.equal(await now(), '60r 62l2+65l 72r 74r 64r');
  await app.page.locator('.group').first().tap();
  await app.tap('Kopie ans Ende');
  assert.equal(await now(), '60r 62l2+65l 72r 74r 64r | 60r 62l2+65l 72r 74r 64r');
  await app.page.locator('.group').nth(1).tap();
  await app.tap('Löschen');
  await app.sees('Abschnitt 2 löschen?');
  await app.page.locator('dialog').getByRole('button', { name: 'Löschen' }).tap();
  assert.equal(await now(), '60r 62l2+65l 72r 74r 64r');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Lied umbenennen, schwarze Tasten umbenennen, neu teilen, löschen nur mit Nachfrage', async () => {
  const app = await open();
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Bearbeiten');
  await app.page.locator('.title button').tap();
  await app.page.getByRole('textbox', { name: 'Titel' }).fill('Entchen');
  await app.tap('Des, Es, Ges …');
  await app.page.locator('dialog').getByRole('button', { name: '4', exact: true }).tap();
  await app.tap('Neu teilen');
  await app.sees('Neu geteilt: 10 Abschnitte.');
  assert.equal(await app.page.locator('.key[data-m="70"] .name').textContent(), 'B');
  assert.equal(await app.page.locator('.key[data-m="71"] .name').textContent(), 'H');
  assert.equal(song(await app.saved(), 'Entchen').sections.length, 10);
  await app.page.locator('.title button').tap();
  await app.tap('Lied löschen');
  await app.sees('„Entchen“ löschen?');
  await app.page.mouse.click(5, 5); // daneben tippen bricht ab
  assert.ok(song(await app.saved(), 'Entchen'));
  await app.page.locator('.title button').tap();
  await app.tap('Lied löschen');
  await app.tap('Endgültig löschen');
  await app.sees('Meine Lieder');
  assert.equal(song(await app.saved(), 'Entchen'), undefined);
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Angefangener Schritt geht beim Verlassen nicht verloren', async () => {
  const app = await open();
  await app.newSong('Halb');
  await app.keys(60);
  await app.tap('Zurück');
  await app.sees('Der letzte Schritt ist noch nicht gespeichert');
  await app.page.locator('dialog').getByRole('button', { name: 'Speichern' }).tap();
  await app.page.locator('.song-page').waitFor();
  assert.equal(short(song(await app.saved(), 'Halb')), '60r');
  await app.close();
});

test('Üben mit Warten: richtige Tasten, erst rechts, dann links, dann beide, dreimal sauber', async () => {
  const app = await open();
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Üben');
  // Rechte Hand: C D E F G G mit den Fingern 1 bis 5
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push((await app.lit()).join());
    await app.tap('Weiter');
    await pause(60);
  }
  assert.deepEqual(seen, ['60r1', '62r2', '64r3', '65r4', '67r5', '67r5']);
  await app.tap('Ja');
  await app.sees('1 von 3 geschafft');
  await playThrough(app);
  await playThrough(app, 'Nein');
  await app.sees('Noch mal von vorn');
  assert.equal(await app.page.locator('.chip[aria-pressed="true"] .dots i.on').count(), 0, 'nach einem Fehler wieder null');
  await playThrough(app);
  await playThrough(app);
  await app.tap('Weiter');
  await app.tap('Verspielt');
  await pause(50);
  assert.equal(await app.page.locator('.chip[aria-pressed="true"] .dots i.on').count(), 0, '„Verspielt“ zählt als Fehler');
  assert.deepEqual(await app.lit(), ['60r1'], 'steht wieder am Anfang');
  for (let i = 0; i < 3; i++) await playThrough(app);
  await app.sees('Die rechte Hand sitzt!');
  await app.tap('Weiter mit links');
  await pause(60);
  assert.deepEqual(await app.lit(), ['48l5', '52l3', '55l1']);
  for (let i = 0; i < 3; i++) await playThrough(app);
  await app.tap('Jetzt beide zusammen');
  await pause(60);
  assert.deepEqual(await app.lit(), ['48l5', '52l3', '55l1', '60r1']);
  await app.tap('Weiter');
  await pause(60);
  assert.deepEqual(await app.lit(), ['62r2', '~48l5', '~52l3', '~55l1'], 'links hält weiter');
  for (let i = 0; i < 3; i++) await playThrough(app);
  await app.sees('Abschnitt 1 sitzt!');
  await app.page.reload(); // Fortschritt übersteht einen Neustart
  await app.sees('1 von 5 Abschnitten sitzt');
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Weiter üben');
  await app.sees('Abschnitt 2');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Tempo: Einzählen, Tasten laufen im eingestellten Tempo, danach die Frage', async () => {
  const app = await open();
  await app.page.getByText('C-Dur-Tonleiter').tap();
  await app.tap('Üben');
  await app.tap('Tempo');
  const plus = app.page.getByRole('button', { name: 'Tempo schneller' });
  for (let i = 0; i < 12; i++) await plus.tap(); // 60 → 120: zwei Schläge pro Sekunde
  assert.equal(await app.page.locator('.stepper output').textContent(), '120');
  await app.page.evaluate(() => {
    window.log = [];
    const watch = () => {
      const keys = [...document.querySelectorAll('.key[data-state="now"]')].map((k) => k.dataset.m).join();
      const count = document.querySelector('.count').textContent;
      const entry = keys || (count && `zähl ${count}`);
      if (entry && window.log.at(-1)?.[0] !== entry) window.log.push([entry, performance.now()]);
      requestAnimationFrame(watch);
    };
    document.querySelector('.key[data-m="60"]').removeAttribute('data-state');
    watch();
  });
  await app.tap('Start');
  await app.page.getByText('Ohne Fehler geschafft?').waitFor({ timeout: 9000 });
  const log = await app.page.evaluate(() => window.log);
  const from = log.findIndex(([k]) => k === 'zähl 1');
  const run = log.slice(from);
  assert.deepEqual(run.map(([k]) => k), ['zähl 1', 'zähl 2', 'zähl 3', 'zähl 4', '60', '62', '64', '65', '67', '69', '71', '72']);
  const start = run[0][1];
  run.forEach(([k, t], i) => assert.ok(Math.abs(t - start - i * 500) < 45, `${k} kommt ${Math.round(t - start - i * 500)} ms daneben`));
  await app.tap('Ja');
  await app.sees('1 von 3 geschafft');
  assert.equal(song(await app.saved(), 'C-Dur-Tonleiter').tempo, 120);
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Vorspielen: richtige Töne zur richtigen Zeit, wirklich hörbar', async () => {
  const app = await open({ init: () => {
    // Alles mitschneiden, was am Lautsprecher ankäme
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(...args) {
        super(...args);
        const tap = this.createScriptProcessor(4096, 1, 1);
        window.tape = { rate: this.sampleRate, chunks: [] };
        tap.onaudioprocess = (e) => window.tape.chunks.push([e.playbackTime, new Float32Array(e.inputBuffer.getChannelData(0))]);
        tap.connect(super.destination);
        this.tap = tap;
      }
      get destination() { return this.tap ?? super.destination; }
    };
  } });
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Bearbeiten');
  await app.page.locator('.title button').tap();
  const plus = app.page.locator('dialog').getByRole('button', { name: 'Tempo schneller' });
  for (let i = 0; i < 8; i++) await plus.tap(); // 80 → 120
  await app.page.locator('dialog').getByRole('button', { name: 'Fertig' }).tap();
  await app.tap('Zurück');
  await app.tap('Abschnitt 1 vorspielen');
  await app.page.getByRole('button', { name: 'Stopp' }).waitFor();
  await app.page.getByRole('button', { name: 'Weiter', exact: true }).waitFor({ timeout: 9000 });
  const { rate, pcm } = await app.page.evaluate(() => {
    const { rate, chunks } = window.tape;
    // Die Stücke schließen aneinander an. Nur wenn eins verloren ging, bleibt eine Lücke.
    const all = [];
    for (const [t, data] of chunks) {
      const at = Math.round((t - chunks[0][0]) * rate);
      if (at - all.length > 3000) all.push(...new Array(at - all.length).fill(0));
      all.push(...data);
    }
    return { rate, pcm: all };
  });
  // Energie einer Tonhöhe an einer Stelle (Goertzel)
  const power = (at, m, seconds = 0.18) => {
    const n = Math.round(rate * seconds);
    const from = Math.round(at * rate);
    const w = 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((m - 69) / 12)) / rate);
    let a = 0;
    let b = 0;
    for (let i = 0; i < n; i++) {
      const x = (pcm[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
      [a, b] = [x + w * a - b, a];
    }
    return a * a + b * b - w * a * b;
  };
  const begin = pcm.findIndex((x) => Math.abs(x) > 0.02) / rate;
  assert.ok(begin >= 0, 'es ist etwas zu hören');
  const rightHand = [[0, 60], [0.5, 62], [1, 64], [1.5, 65], [2, 67], [3, 67]];
  for (const [t, m] of rightHand) {
    const own = power(begin + t + 0.1, m);
    const neighbours = [m - 1, m + 1].map((x) => power(begin + t + 0.1, x));
    assert.ok(own > 8 * Math.max(...neighbours), `Ton ${m} klingt bei ${t} s`);
  }
  // Tiefe Töne liegen dichter beieinander, dafür braucht es ein längeres Stück
  for (const m of [48, 52, 55]) assert.ok(power(begin + 0.1, m, 0.8) > 8 * power(begin + 0.1, m + 1, 0.8), `linke Hand ${m} klingt mit`);
  assert.ok(pcm.reduce((max, x) => Math.max(max, Math.abs(x)), 0) <= 1, 'übersteuert nicht');
  assert.equal(await app.page.locator('.chip[aria-pressed="true"]').getAttribute('data-hand'), 'r', 'danach geht es mit rechts weiter');
  // Die eine Warnung kommt vom Mitschneiden hier im Test
  assert.deepEqual(app.errors.filter((e) => !e.includes('ScriptProcessorNode')), []);
  await app.close();
});

test('Vorspielen beim Üben: nur die gewählte Hand, Stopp geht jederzeit', async () => {
  const app = await open();
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Üben');
  await app.page.getByRole('button', { name: 'Links' }).tap();
  await app.tap('Vorspielen');
  await app.page.locator('.key[data-state="now"]').first().waitFor();
  assert.deepEqual((await app.lit()).map((k) => k.slice(0, 3)), ['48l', '52l', '55l']);
  await app.tap('Stopp');
  await pause(50);
  assert.equal(await app.page.locator('.chip[aria-pressed="true"]').getAttribute('data-hand'), 'l');
  await app.tap('Weiter');
  await app.tap('Üben beenden');
  await app.tap('Ganzes Lied anhören');
  await app.page.locator('.key[data-state="now"]').first().waitFor();
  assert.deepEqual((await app.lit()).map((k) => k.slice(0, 3)), ['48l', '52l', '55l', '60r']);
  await app.tap('Stopp');
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Anhören im Eintrage-Modus läuft mit und hört am Ende auf', async () => {
  const app = await open();
  await app.newSong('Hören');
  for (const m of [60, 64, 67]) {
    await app.keys(m);
    await app.tap('Speichern');
  }
  await app.page.locator('.step').first().tap();
  await app.tap('Fertig');
  await app.tap('Anhören');
  await app.page.locator('.step.playing').waitFor();
  await app.page.getByRole('button', { name: 'Anhören' }).waitFor({ timeout: 6000 });
  assert.equal(await app.page.locator('.step.playing').count(), 0);
  assert.deepEqual(app.errors, []);
  await app.close();
});

test('Sichern und auf einem anderen Gerät laden, auch doppelt und mit falscher Datei', async () => {
  const first = await open();
  await first.newSong('Mitnehmen');
  await first.keys(61, 65);
  await first.tap('Speichern');
  await first.tap('Üben');
  await playThrough(first);
  await first.sees('1 von 3 geschafft');
  await first.tap('Üben beenden');
  await first.tap('Zurück zu den Liedern');
  await first.tap('Einstellungen');
  const [download] = await Promise.all([first.page.waitForEvent('download'), first.tap('Sichern')]);
  assert.match(download.suggestedFilename(), /^Klavier-Lieder \d{4}-\d\d-\d\d\.json$/);
  const path = await download.path();
  await first.sees('Zuletzt gesichert am');

  const second = await open();
  await second.tap('Einstellungen');
  const file = second.page.locator('input[type=file]');
  await file.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await second.sees('Das ist keine Lieder-Datei aus dieser App.');
  await second.tap('Verstanden');
  await file.setInputFiles(path);
  await second.sees('3 Lieder geladen.');
  const a = await first.saved();
  const b = await second.saved();
  assert.equal(short(song(b, 'Mitnehmen')), short(song(a, 'Mitnehmen')));
  assert.ok(b.progress.some((p) => Object.values(p).some((x) => x.streak === 1)), 'Fortschritt kommt mit');
  await file.setInputFiles(path);
  await second.sees('3 davon hast du schon.');
  await second.tap('Beide behalten');
  await pause(200);
  const c = await second.saved();
  assert.equal(c.songs.length, b.songs.length + 3);
  assert.deepEqual([...first.errors, ...second.errors], []);
  await first.close();
  await second.close();
});

test('Läuft in einem Unterordner wie bei GitHub Pages, auch ohne Internet, samt Klang', async () => {
  const server = await startServer(join(appDir, '../'));
  const app = await open({ to: `${server.url}${basename(appDir)}/` });
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).length))).some((n) => n > 50));
  await app.context.setOffline(true);
  await app.page.reload();
  await app.page.getByText('Alle meine Entchen').tap();
  await app.tap('Üben');
  await app.sees('Rechts');
  const sound = await app.page.evaluate(async () => (await fetch('sound/60.mp3')).status);
  assert.equal(sound, 200);
  assert.deepEqual(app.errors, []);
  await app.close();
  server.stop();
});

test('Neue Version: meldet sich, lädt erst auf Knopfdruck, Lieder bleiben', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'klavier-'));
  await cp(appDir, dir, { recursive: true, filter: (f) => !/node_modules|\.git($|\/)/.test(f) });
  const server = await startServer(`${dir}/`);
  const app = await open({ to: server.url });
  await app.newSong('Alt und treu');
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.reload();
  await writeFile(join(dir, 'js/version.js'), "export const VERSION = '9.9';\n");
  const old = await readFile(join(dir, 'sw.js'), 'utf8');
  await app.tap('Einstellungen');
  // Halb umgestellter Server: sw.js ist neu, eine Datei passt nicht dazu. Dann bleibt alles beim Alten.
  await writeFile(join(dir, 'sw.js'), old.replace(/klavier-\w{12}/, 'klavier-000000000999'));
  await app.tap('Nach neuer Version suchen');
  await app.sees('Das hat nicht geklappt.');
  await promisify(execFile)(process.execPath, ['tools/build-sw.mjs'], { cwd: dir });
  await app.tap('Nach neuer Version suchen');
  await app.tap('Neue Version laden');
  await app.sees('Alt und treu');
  await app.tap('Einstellungen');
  await app.sees('Version 9.9');
  await app.close();
  server.stop();
  await rm(dir, { recursive: true });
});

test('Display bleibt beim Üben an und geht danach wieder in den Normalzustand', async () => {
  const app = await open({ init: () => {
    window.locks = 0;
    const request = async () => {
      window.locks += 1;
      const lock = new EventTarget();
      lock.release = async () => { window.locks -= 1; lock.dispatchEvent(new Event('release')); };
      window.dropLock = lock.release;
      return lock;
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
  } });
  await app.page.getByText('Alle meine Entchen').tap();
  assert.equal(await app.page.evaluate(() => window.locks), 0);
  await app.tap('Üben');
  assert.equal(await app.page.evaluate(() => window.locks), 1);
  // iOS lässt die Sperre los, wenn man kurz die App wechselt. Danach muss sie wiederkommen.
  await app.page.evaluate(() => { window.dropLock(); document.dispatchEvent(new Event('visibilitychange')); });
  await pause(50);
  assert.equal(await app.page.evaluate(() => window.locks), 1);
  await app.tap('Üben beenden');
  assert.equal(await app.page.evaluate(() => window.locks), 0);
  await app.close();
});

test('Weite Lagen: zwei Ausschnitte, Ausschnitt rückt mit, Drehen stört nicht', async () => {
  const app = await open();
  await app.newSong('Weit');
  const left = app.page.getByRole('button', { name: 'Klaviatur nach links' });
  await app.keys(72);
  await app.tap('Links');
  await app.keys(36, 43);
  await app.tap('Speichern');
  await app.tap('Rechts');
  await app.keys(60);
  await app.tap('Speichern');
  for (let i = 0; i < 3; i++) await left.tap();
  await app.keys(36);
  await app.tap('Speichern');
  await app.tap('Üben');
  const visible = (m) => app.page.locator(`.key[data-m="${m}"]`).first().evaluate((k) => {
    const a = k.getBoundingClientRect();
    const b = k.closest('.keyboard').getBoundingClientRect();
    return a.left >= b.left - 1 && a.right <= b.right + 1;
  });
  assert.equal(await visible(72), true);
  await app.tap('Weiter');
  await pause(700);
  assert.equal(await visible(60), true);
  await app.tap('Weiter');
  await pause(700);
  assert.equal(await visible(36), true, 'Ausschnitt ist mitgerückt');
  assert.equal(await visible(72), false);
  await app.tap('Beide');
  await pause(100);
  assert.equal(await app.page.locator('.pane').count(), 2, 'jede Hand hat ihren Ausschnitt');
  await app.page.setViewportSize({ width: 393, height: 852 });
  await pause(200);
  assert.deepEqual(await app.lit(), ['36l', '43l', '72r']);
  assert.deepEqual(app.errors, []);
  await app.close();
});

for (const phone of Object.keys(PHONES)) {
  test(`Nichts ragt aus dem Bild: ${phone}`, async () => {
    const app = await open({ phone });
    const { width, height, left, right, top, bottom } = PHONES[phone];
    const check = async (where) => {
      await pause(60);
      const out = await app.page.evaluate(({ width, height, left, right, top, bottom }) => {
        const bad = [];
        for (const el of document.querySelectorAll('button, h1, h2, p, .minimap, .keyboard, .stepper')) {
          if (!el.checkVisibility() || el.closest('.strip, .actions, .toast') || el.classList.contains('message')) continue;
          const r = el.getBoundingClientRect();
          if (!r.width || (document.querySelector('dialog') && !el.closest('dialog'))) continue;
          const scrolls = el.closest('.scroll, dialog'); // darf nach unten weiterlaufen
          if (r.left < left - 1 || r.right > width - right + 1 || r.top < top - 1 || (!scrolls && r.bottom > height - bottom + 1)) {
            bad.push(`${el.tagName} „${el.textContent.slice(0, 24)}“ ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
          }
        }
        // Knöpfe dürfen sich nicht überdecken
        const buttons = [...document.querySelectorAll('button')].filter((b) => b.checkVisibility() && !b.closest('.strip, .actions, .overlay') && !document.querySelector('dialog, .overlay:not([hidden])'));
        for (const [i, a] of buttons.entries()) {
          const p = a.getBoundingClientRect();
          for (const b of buttons.slice(i + 1)) {
            const q = b.getBoundingClientRect();
            const x = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            if (x > 1 && y > 1) bad.push(`„${a.textContent}“ überdeckt „${b.textContent}“`);
          }
        }
        return bad;
      }, { width, height, left, right, top, bottom });
      assert.deepEqual(out, [], where);
    };
    const keyWidth = () => app.page.locator('.key.white').first().evaluate((k) => k.getBoundingClientRect().width);

    await check('Liederliste');
    await app.tap('Einstellungen');
    await check('Einstellungen');
    await app.tap('Zurück');
    await app.page.getByText('Alle meine Entchen').tap();
    await check('Lied');
    await app.tap('Üben');
    for (const phase of ['Rechts', 'Links', 'Beide']) {
      await app.page.getByRole('button', { name: phase }).tap();
      await check(`Üben ${phase}`);
      if (width > height) assert.ok((await keyWidth()) >= 33, `Tasten groß genug (${phase}: ${await keyWidth()})`);
    }
    await app.tap('Tempo');
    await check('Üben im Tempo');
    await app.tap('Start');
    await check('läuft');
    await app.tap('Verspielt');
    await app.tap('Vorspielen');
    await check('Vorspielen');
    await app.tap('Stopp');
    await app.tap('Warten');
    await playThrough(app);
    await check('nach einem Durchgang');
    await app.tap('Üben beenden');
    await app.tap('Bearbeiten');
    await check('Eintragen');
    await app.keys(72);
    await check('Eintragen mit Ton');
    await app.page.locator('.length').tap();
    await check('Länge');
    await app.page.getByRole('button', { name: /^2/ }).last().tap();
    await app.page.locator('.title button').tap();
    await check('Lied-Einstellungen');
    assert.deepEqual(app.errors, []);
    await app.close();
  });
}

// ---- Ausführen, mehrere gleichzeitig ----
const only = process.argv[2]?.toLowerCase();
const queue = tests.filter((t) => !only || t.name.toLowerCase().includes(only));
if (await build() !== await readFile(join(appDir, 'sw.js'), 'utf8')) {
  console.log('FEHLT  sw.js ist veraltet, bitte „npm run build“');
  process.exitCode = 1;
}
let failed = 0;
const begin = Date.now();
await Promise.all(Array.from({ length: 5 }, async () => {
  while (queue.length) {
    const { name, run } = queue.shift();
    try {
      await run();
      console.log(`ok     ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FEHLT  ${name}\n       ${String(error.stack ?? error).split('\n').slice(0, 9).join('\n       ')}`);
    }
  }
}));
await finish();
console.log(failed ? `\n${failed} fehlgeschlagen` : '\nAlles in Ordnung', `(${Math.round((Date.now() - begin) / 1000)} s)`);
if (failed) process.exitCode = 1;
