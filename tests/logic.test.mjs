import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../js/notes.js';
import * as S from '../js/song.js';
import { buildTimeline, eventAt, keysAt } from '../js/timeline.js';
import { notesRange, planExcerpt, planPane } from '../js/excerpt.js';
import * as P from '../js/progress.js';
import { makeBackup, readBackup } from '../js/backup.js';
import { exampleSongs } from '../js/examples.js';

const note = (m, h = 'r', f = null) => ({ m, h, f });
const step = (id, notes, len = null) => ({ id, notes, len });
const songOf = (...sizes) => {
  let k = 0;
  return {
    ...S.newSong('Test'),
    sections: sizes.map((n, i) => ({ id: `a${i}`, steps: Array.from({ length: n }, () => step(`s${k}`, [note(60 + (k++ % 12))])) })),
  };
};
const layout = (song) => song.sections.map((s) => s.steps.map((x) => x.id).join(' ')).join(' | ');
// Zufall mit festem Startwert, damit ein Fehler wiederholbar ist
const random = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

test('Notennamen sind deutsch', () => {
  const names = (flats) => Array.from({ length: 12 }, (_, i) => N.noteName(60 + i, flats)).join(' ');
  assert.equal(names(false), 'C Cis D Dis E F Fis G Gis A Ais H');
  assert.equal(names(true), 'C Des D Es E F Ges G As A B H');
});

test('Klaviatur hat 88 Tasten, 52 davon weiß, lückenlos', () => {
  const all = Array.from({ length: 88 }, (_, i) => N.LOWEST + i);
  const white = all.filter((m) => !N.isBlack(m));
  assert.deepEqual(white.map(N.whiteIndex), Array.from({ length: 52 }, (_, i) => i));
  assert.equal(N.whiteIndex(N.LOWEST), 0);
  assert.equal(N.whiteIndex(N.HIGHEST), 51);
  assert.equal(N.whiteIndex(N.MIDDLE_C), 23);
  for (const m of all.filter(N.isBlack)) {
    const { x, w } = N.keyRect(m);
    const edge = N.whiteIndex(m) + 1;
    assert.ok(x < edge && x + w > edge, `schwarze Taste ${m} liegt über der Fuge`);
  }
});

test('Schritte anhängen: nach acht Schlägen beginnt ein neuer Abschnitt', () => {
  let song = S.newSong('x');
  for (let i = 0; i < 18; i++) song = S.addStep(song, S.newStep([note(60)]));
  assert.deepEqual(song.sections.map((s) => s.steps.length), [8, 8, 2]);
  let half = S.newSong('x');
  for (let i = 0; i < 17; i++) half = S.addStep(half, S.newStep([note(60)], 0.5));
  assert.deepEqual(half.sections.map((s) => s.steps.length), [16, 1]);
});

test('Schritt in der Mitte einfügen, ändern, löschen, verdoppeln', () => {
  const song = songOf(3, 2);
  assert.equal(layout(S.addStep(song, step('neu', []), 's1')), 's0 s1 neu s2 | s3 s4');
  assert.equal(layout(S.addStep(song, step('neu', []), 's2')), 's0 s1 s2 neu | s3 s4');
  assert.equal(layout(S.addStep(song, step('neu', []), 's4')), 's0 s1 s2 | s3 s4 neu');
  assert.equal(layout(S.removeStep(song, 's3')), 's0 s1 s2 | s4');
  assert.equal(layout(S.removeStep(S.removeStep(song, 's3'), 's4')), 's0 s1 s2');
  const changed = S.updateStep(song, 's1', { len: 2 });
  assert.equal(S.findStep(changed, 's1').step.len, 2);
  assert.equal(S.findStep(song, 's1').step.len, null, 'das alte Lied bleibt unverändert');
  const copy = S.copyStep(song, 's1');
  assert.equal(layout(copy.song), `s0 s1 ${copy.id} s2 | s3 s4`);
});

test('Verschieben tauscht mit dem Nachbarn, auch über Abschnitte hinweg', () => {
  const song = songOf(2, 2);
  assert.equal(layout(S.moveStep(song, 's1', -1)), 's1 s0 | s2 s3');
  assert.equal(layout(S.moveStep(song, 's1', 1)), 's0 s2 | s1 s3');
  assert.equal(layout(S.moveStep(song, 's0', -1)), 's0 s1 | s2 s3');
  assert.equal(layout(S.moveStep(song, 's3', 1)), 's0 s1 | s2 s3');
});

test('Abschnitte teilen, verbinden, neu aufteilen, kopieren', () => {
  const song = songOf(4, 2);
  assert.equal(layout(S.splitBefore(song, 's2')), 's0 s1 | s2 s3 | s4 s5');
  assert.equal(layout(S.splitBefore(song, 's4')), 's0 s1 s2 s3 | s4 s5');
  assert.equal(layout(S.joinWithPrevious(song, 's4')), 's0 s1 s2 s3 s4 s5');
  assert.equal(layout(S.joinWithPrevious(song, 's0')), layout(song));
  assert.equal(layout(S.resplit(song, 4)), 's0 s1 s2 s3 | s4 s5');
  assert.equal(layout(S.resplit(songOf(9), 8)), 's0 s1 s2 s3 s4 s5 s6 s7 s8', 'kein Mini-Abschnitt am Ende');
  const copied = S.copySectionToEnd(song, 'a1');
  assert.equal(copied.sections.length, 3);
  const ids = S.allSteps(copied).map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'Kopien haben eigene Kennungen');
});

test('Umbauen verliert nie Schritte (400 zufällige Folgen)', () => {
  const rnd = random(7);
  for (let round = 0; round < 400; round++) {
    let song = songOf(...Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => 1 + Math.floor(rnd() * 5)));
    const before = S.allSteps(song).map((s) => s.id).sort().join();
    for (let i = 0; i < 12; i++) {
      const steps = S.allSteps(song);
      const id = steps[Math.floor(rnd() * steps.length)].id;
      song = [
        () => S.moveStep(song, id, rnd() < 0.5 ? -1 : 1),
        () => S.splitBefore(song, id),
        () => S.joinWithPrevious(song, id),
        () => S.resplit(song, 1 + Math.floor(rnd() * 8)),
      ][Math.floor(rnd() * 4)]();
      assert.ok(song.sections.every((s) => s.steps.length), 'kein leerer Abschnitt');
    }
    assert.equal(S.allSteps(song).map((s) => s.id).sort().join(), before);
  }
});

test('Zeitachse: Töne klingen, bis dieselbe Hand wieder spielt', () => {
  const steps = [
    step('1', [note(48, 'l'), note(60)], 1), step('2', [note(62)], 1),
    step('3', [], 1), step('4', [note(64)], 0.5), step('5', [note(50, 'l')]),
  ];
  const both = buildTimeline(steps, 'b');
  assert.deepEqual(both.events.map((e) => [e.id, e.t]), [['1', 0], ['2', 1], ['4', 3], ['5', 3.5]]);
  assert.deepEqual(both.events[0].notes.map((n) => n.dur), [2, 1], 'links hält bis zur Pause');
  assert.equal(both.end, 4.5);
  const left = buildTimeline(steps, 'l');
  assert.deepEqual(left.events.map((e) => [e.id, e.t]), [['1', 0], ['5', 3.5]]);
  const late = buildTimeline(steps.slice(1), 'l');
  assert.equal(late.start, 2, 'lange Vorpause wird übersprungen');
  assert.deepEqual(buildTimeline([], 'b'), { events: [], start: 0, end: 0 });
  assert.equal(buildTimeline([step('x', [note(60)], 1), ...Array.from({ length: 9 }, (_, i) => step(`l${i}`, [note(40, 'l')], 1))], 'r').events[0].notes[0].dur, 4, 'höchstens vier Schläge');
});

test('Welche Tasten gerade unten sind', () => {
  const { events } = buildTimeline([
    step('1', [note(48, 'l', 5), note(60, 'r', 1)]), step('2', [note(62)]), step('3', [note(62)]),
  ]);
  assert.equal(eventAt(events, -1), -1);
  assert.equal(eventAt(events, 1.5), 1);
  assert.deepEqual([...keysAt(events, 0)], [[48, { hand: 'l', finger: 5, state: 'now' }], [60, { hand: 'r', finger: 1, state: 'now' }]]);
  assert.deepEqual([...keysAt(events, 1)].map(([m, k]) => [m, k.state]), [[62, 'now'], [48, 'hold']]);
  assert.ok(!keysAt(events, 1.95, { release: true }).has(62), 'kurz vor der Wiederholung geht die Taste hoch');
});

test('Ausschnitt: gespielte Tasten sind immer zu sehen, die nächsten auch, wenn sie passen', () => {
  const rnd = random(42);
  for (let round = 0; round < 1500; round++) {
    const wild = 3 + rnd() * 30;
    const base = 30 + Math.floor(rnd() * 40);
    const make = (h, shift) => Array.from({ length: 1 + Math.floor(rnd() * 4) }, () =>
      note(Math.min(108, Math.max(21, Math.round(base + shift + (rnd() - 0.5) * wild))), h));
    const events = Array.from({ length: 1 + Math.floor(rnd() * 20) }, (_, i) => {
      const which = rnd();
      return { t: i, notes: [...(which < 0.7 ? make('r', 12) : []), ...(which > 0.4 ? make('l', -12) : [])] };
    });
    for (const width of [300, 550, 640, 780]) {
      const panes = planExcerpt(events, { hand: 'b', width });
      for (const pane of panes) {
        assert.equal(pane.pos.length, events.length);
        events.forEach((e, i) => {
          const mine = e.notes.filter((n) => pane.hand === 'b' || n.h === pane.hand);
          const range = notesRange(mine);
          assert.ok(pane.pos[i] >= 0 && pane.pos[i] + pane.count <= N.WHITE_KEYS, 'bleibt auf der Klaviatur');
          if (range) assert.ok(range[0] >= pane.pos[i] && range[1] < pane.pos[i] + pane.count, 'aktuelle Töne sichtbar');
          const next = events[i + 1] && notesRange(events[i + 1].notes.filter((n) => pane.hand === 'b' || n.h === pane.hand));
          if (range && next) {
            const lo = Math.min(range[0], next[0]);
            const hi = Math.max(range[1], next[1]);
            if (hi - lo + 1 <= pane.count) assert.ok(lo >= pane.pos[i] && hi < pane.pos[i] + pane.count, 'nächste Töne sichtbar');
          }
        });
      }
    }
  }
});

test('Ausschnitt: kleine Stücke stehen still, weit entfernte Hände bekommen zwei Ausschnitte', () => {
  const melody = [60, 62, 64, 65, 67].map((m, t) => ({ t, notes: [note(m)] }));
  const [pane] = planExcerpt(melody, { hand: 'r', width: 640 });
  assert.equal(new Set(pane.pos).size, 1);
  assert.ok(pane.count >= 7 && pane.count <= 15);
  const far = [{ t: 0, notes: [note(36, 'l'), note(84)] }];
  assert.deepEqual(planExcerpt(far, { hand: 'b', width: 640 }).map((p) => p.hand), ['l', 'r']);
  const near = [{ t: 0, notes: [note(48, 'l'), note(64)] }];
  assert.equal(planExcerpt(near, { hand: 'b', width: 640 }).length, 1);
  assert.equal(planPane([[note(21)]], { min: 10, max: 15 }).pos[0], 0, 'am linken Rand');
});

test('Dreimal hintereinander fehlerfrei, sonst von vorn', () => {
  const [, ducks] = exampleSongs();
  const steps = ducks.sections[0].steps;
  assert.deepEqual(P.phasesOf(steps), ['r', 'l', 'b']);
  let p = {};
  const run = (phase, ...results) => results.forEach((ok) => { p = P.recordRun(p, steps, phase, ok); });
  run('r', true, true);
  assert.deepEqual([P.phaseState(p, steps, 'r').streak, P.phaseState(p, steps, 'r').done], [2, false]);
  run('r', false);
  assert.equal(P.phaseState(p, steps, 'r').streak, 0);
  run('r', true, true, true);
  assert.equal(P.phaseState(p, steps, 'r').done, true);
  assert.equal(P.openPhase(p, steps), 'l');
  run('r', false);
  assert.equal(P.phaseState(p, steps, 'r').done, true, 'was sitzt, bleibt');
  run('l', true, true, true);
  assert.equal(P.openPhase(p, steps), 'b');
  assert.equal(P.isDone(p, steps), false);
  run('b', true, true, true);
  assert.equal(P.isDone(p, steps), true);
  assert.equal(P.songProgress(ducks, p).done, 1);
  assert.equal(P.nextSection(ducks, p).id, ducks.sections[1].id);
});

test('Fortschritt hängt am Inhalt: Wiederholung zählt mit, Änderung setzt nur die betroffene Hand zurück', () => {
  const [, ducks] = exampleSongs();
  const [, second, third] = ducks.sections;
  let p = {};
  for (const phase of ['r', 'l', 'b']) for (let i = 0; i < 3; i++) p = P.recordRun(p, second.steps, phase, true);
  assert.equal(P.isDone(p, third.steps), true, 'gleicher Abschnitt sitzt auch');
  const first = second.steps[0];
  const changed = S.updateStep(ducks, first.id, { notes: first.notes.map((n) => (n.h === 'r' ? { ...n, m: 71 } : n)) });
  const steps = changed.sections[1].steps;
  assert.equal(P.phaseState(p, steps, 'r').done, false);
  assert.equal(P.phaseState(p, steps, 'l').done, true);
  assert.equal(P.phaseState(p, steps, 'b').done, false);
  const fingers = S.updateStep(ducks, first.id, { len: 2, notes: first.notes.map((n) => ({ ...n, f: 1 })) });
  assert.equal(P.isDone(p, fingers.sections[1].steps), true, 'Finger und Länge ändern setzt nichts zurück');
});

test('Sichern und Laden ergibt dasselbe', () => {
  const songs = exampleSongs();
  const progress = { [songs[0].id]: P.recordRun({}, songs[0].sections[0].steps, 'r', true) };
  const back = readBackup(makeBackup(songs, progress));
  assert.deepEqual(back.map((e) => e.song), songs);
  assert.deepEqual(back[0].progress, progress[songs[0].id]);
  assert.deepEqual(back[1].progress, {});
});

test('Kaputte oder fremde Dateien bringen nichts durcheinander', () => {
  for (const bad of ['', 'kein json', '[]', '{}', 'null', '{"format":"anders","songs":[]}', '{"format":"klavier-lieder","version":1,"songs":[]}', '{"format":"klavier-lieder","version":1,"songs":[null,5]}']) {
    assert.throws(() => readBackup(bad), /Lieder/);
  }
  assert.throws(() => readBackup('{"format":"klavier-lieder","version":2,"songs":[]}'), /neueren Version/);
  const song = S.cleanSong({
    title: '  ', tempo: 9999, flats: 'ja', id: '<img>',
    sections: [null, { steps: 'x' }, { steps: [{ notes: [{ m: 60.5 }, { m: 200 }, { m: 60, h: 'q', f: 9 }, { m: 60 }, null], len: -1 }, 7] }],
  });
  assert.equal(song.title, 'Ohne Titel');
  assert.equal(song.tempo, 200);
  assert.match(song.id, /^\w+$/);
  assert.equal(song.sections.length, 1);
  assert.deepEqual(song.sections[0].steps[0].notes, [{ m: 60, h: 'r', f: null }]);
  assert.equal(song.sections[0].steps[0].len, null);
});

test('Übungslieder: Abschnitte passen, Finger stimmen', () => {
  const [scale, ducks] = exampleSongs();
  assert.deepEqual(scale.sections.map((s) => s.steps.length), [8, 7]);
  assert.deepEqual(ducks.sections.map((s) => s.steps.length), [6, 5, 5, 6, 5]);
  const tune = S.allSteps(ducks).map((s) => N.noteName(s.notes.find((n) => n.h === 'r').m)).join('');
  assert.equal(tune, 'CDEFGG' + 'AAAAG' + 'AAAAG' + 'FFFFEE' + 'DDDDC');
  for (const s of [scale, ducks].flatMap(S.allSteps)) {
    for (const h of ['r', 'l']) {
      const fingers = s.notes.filter((n) => n.h === h).map((n) => n.f);
      assert.equal(new Set(fingers).size, fingers.length, 'kein Finger doppelt');
    }
  }
});
