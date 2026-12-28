import { audio } from '../audio.js';
import { notesRange } from '../excerpt.js';
import { Keyboard } from '../keyboard.js';
import { Minimap } from '../minimap.js';
import { WHITE_KEYS, noteName } from '../notes.js';
import { Player } from '../player.js';
import { nextSection, playable } from '../progress.js';
import { go } from '../router.js';
import {
  LENGTHS, SECTION_BEATS, TEMPO, addStep, allSteps, copySectionToEnd, copyStep, findStep, joinWithPrevious, lengthLabel,
  moveStep, newStep, removeSection, removeStep, resplit, sectionBeats, sortNotes, splitBefore, updateStep,
} from '../song.js';
import { store } from '../store.js';
import { buildTimeline, eventAt, keysAt } from '../timeline.js';
import { ask, button, h, icon, iconButton, openDialog, plural, segments, stepper, toast } from '../ui.js';
import { keepAwake } from '../wakelock.js';

const HAND = { r: 'Rechts', l: 'Links' };
const KEY_WIDTH = 50;

/** Lied eintragen: Tasten antippen, Schritt speichern, der nächste. */
export function editorView(root, { songId }) {
  let song = store.songs.get(songId);
  if (!song) return void go('library');

  const undo = [];
  let selected = null; // Kennung des Schritts, der gerade geändert wird
  let after = null; // neue Schritte kommen nach diesem, sonst ans Ende
  let draft = { notes: [], len: null }; // der neue, noch nicht gespeicherte Schritt
  let hand = 'r';
  let active = null; // Taste, die gerade einen Finger bekommt
  let playing = null; // Schritt, der beim Anhören klingt
  let count = 14;
  let open = true;
  const places = { r: 21, l: 9 }; // linke Taste des Ausschnitts, für jede Hand eigene Stelle

  const player = new Player(audio);
  const keyboard = new Keyboard({ flats: song.flats, onKey: tapKey });
  const minimap = new Minimap({ onMove: (x) => scroll(Math.round(x - count / 2)) });
  const bar = h('header', { class: 'bar' });
  const strip = h('div', { class: 'strip' });
  const tools = h('div', { class: 'tools' });
  const board = h('div', { class: 'board' }, keyboard.el);
  root.append(bar, h('main', { class: 'editor' }, strip, tools,
    h('div', { class: 'finder' },
      iconButton('left', 'Klaviatur nach links', () => scroll(places[hand] - 7)),
      minimap.el,
      iconButton('right', 'Klaviatur nach rechts', () => scroll(places[hand] + 7))),
    board));

  const current = () => (selected ? findStep(song, selected).step : draft);

  // ---- Ändern ----

  function change(next, { keep = false } = {}) {
    if (next === song) return;
    undo.push(song);
    if (undo.length > 100) undo.shift();
    song = store.saveSong(next);
    if (!keep) active = null;
    render();
  }

  function goBack() {
    if (!undo.length) return;
    song = store.saveSong(undo.pop());
    if (selected && !findStep(song, selected)) selected = null;
    if (after && !findStep(song, after)) after = null;
    active = null;
    render();
  }

  function setCurrent(patch) {
    if (selected) return change(updateStep(song, selected, patch), { keep: true });
    draft = { ...draft, ...patch };
    render();
  }

  function tapKey(m) {
    if (player.running) stopListening();
    const { notes } = current();
    const found = notes.find((n) => n.m === m);
    // Ausgewählte Taste noch mal antippen nimmt sie weg. Eine andere wird erst mal nur ausgewählt, für den Finger.
    if (found && found.h === hand && active === m) {
      active = null;
      return setCurrent({ notes: notes.filter((n) => n !== found) });
    }
    audio.tap(m);
    active = m;
    if (!found) return setCurrent({ notes: sortNotes([...notes, { m, h: hand, f: null }]) });
    if (found.h !== hand) return setCurrent({ notes: notes.map((n) => (n === found ? { ...n, h: hand, f: null } : n)) });
    render();
  }

  function setFinger(f) {
    const { notes } = current();
    const target = notes.find((n) => n.m === active);
    if (!target) return;
    setCurrent({
      notes: notes.map((n) => {
        if (n === target) return { ...n, f: n.f === f ? null : f };
        return n.h === target.h && n.f === f ? { ...n, f: null } : n; // jeder Finger nur einmal
      }),
    });
  }

  function setHand(next) {
    hand = next;
    active = null;
    render();
  }

  function saveDraft(notes = draft.notes) {
    const step = newStep(notes, draft.len);
    const next = addStep(song, step, after);
    if (notes === draft.notes) draft = { ...draft, notes: [] };
    if (after) after = step.id; // der nächste kommt wieder dahinter
    change(next);
    strip.querySelector(`[data-id="${step.id}"]`)?.classList.add('fresh');
    reveal();
  }

  function select(id) {
    if (player.running) stopListening();
    selected = id;
    active = null;
    if (id) {
      const { notes } = current();
      if (notes.length && !notes.some((n) => n.h === hand)) hand = notes[0].h;
      showNotes(notes.filter((n) => n.h === hand));
      notes.forEach((n) => audio.tap(n.m));
    }
    render();
    reveal();
  }

  function insertAfter(id) {
    selected = null;
    after = id;
    active = null;
    render();
    reveal();
  }

  async function chooseLength() {
    const { len } = current();
    const value = await openDialog((close) => [
      h('h2', {}, 'Wie lange bis zum nächsten Schritt?'),
      h('p', {}, 'In Schlägen. Ohne Angabe zählt der Schritt als ein Schlag.'),
      h('div', { class: 'lengths' },
        LENGTHS.map(([v, short, name]) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(v === len), onclick: () => close(v) },
          h('b', {}, short), h('small', {}, name))),
        h('button', { type: 'button', class: 'btn', 'aria-pressed': String(len === null), onclick: () => close('none') }, h('b', {}, '–'), h('small', {}, 'keine Angabe'))),
    ]);
    if (value !== null) setCurrent({ len: value === 'none' ? null : value });
  }

  async function sectionMenu(section, number) {
    const choice = await ask(`Abschnitt ${number}`, null, [
      ['delete', 'Löschen', 'danger'],
      ...(number > 1 ? [['join', `Mit Abschnitt ${number - 1} verbinden`]] : []),
      ['copy', 'Kopie ans Ende'],
    ]);
    if (choice === 'join') change(joinWithPrevious(song, section.steps[0].id));
    if (choice === 'copy') {
      insertAfter(null);
      change(copySectionToEnd(song, section.id));
      toast(`Abschnitt ${number} steht jetzt auch am Ende.`);
      reveal();
    }
    if (choice === 'delete') {
      const sure = await ask(`Abschnitt ${number} löschen?`, `Das sind ${plural(section.steps.length, 'Schritt', 'Schritte')}. Mit „Rückgängig“ kommen sie zurück.`,
        [[true, 'Löschen', 'danger']]);
      if (!sure) return;
      const gone = new Set(section.steps.map((s) => s.id));
      if (gone.has(selected)) selected = null;
      if (gone.has(after)) after = null;
      change(removeSection(song, section.id));
    }
  }

  async function songMenu() {
    let size = SECTION_BEATS;
    const result = await openDialog((close) => {
      const title = h('input', { type: 'text', value: song.title, maxlength: '80', autocomplete: 'off', 'aria-label': 'Titel', enterkeyhint: 'done' });
      let { tempo, flats } = song;
      const finish = (action) => close({ action, fields: { title: title.value.trim() || song.title, tempo, flats } });
      return [
        h('form', {
          class: 'fields',
          onsubmit: (e) => {
            e.preventDefault();
            finish('save');
          },
        },
        h('label', {}, h('span', {}, 'Titel'), title),
        h('div', { class: 'field' }, h('span', {}, 'Tempo, Schläge pro Minute'),
          stepper({ value: tempo, min: TEMPO.min, max: TEMPO.max, step: 5, label: 'Tempo', caption: null, onchange: (v) => { tempo = v; } })),
        h('div', { class: 'field' }, h('span', {}, 'Schwarze Tasten heißen'),
          segments([[false, 'Cis, Dis, Fis …'], [true, 'Des, Es, Ges …']], flats, (v) => { flats = v; }, { label: 'Schwarze Tasten' })),
        h('div', { class: 'field' }, h('span', {}, 'Schläge pro Abschnitt'),
          h('div', { class: 'row' },
            segments([[4, '4'], [8, '8'], [16, '16']], size, (v) => { size = v; }, { label: 'Schläge pro Abschnitt' }),
            button('Neu teilen', () => finish('resplit')))),
        h('div', { class: 'choices' },
          button('Lied löschen', () => finish('delete'), { kind: 'danger' }),
          h('button', { type: 'submit', class: 'btn primary' }, 'Fertig'))),
      ];
    }, { kind: 'wide' });
    if (!result) return;
    if (result.action === 'delete') {
      const sure = await ask(`„${song.title}“ löschen?`, 'Alle Töne und dein Fortschritt in diesem Lied sind dann weg. Das geht nicht rückgängig.',
        [[true, 'Endgültig löschen', 'danger']]);
      if (!sure) return;
      store.removeSong(songId);
      return go('library');
    }
    const { title, tempo, flats } = result.fields;
    const renamed = flats !== song.flats;
    if (renamed || title !== song.title || tempo !== song.tempo) change({ ...song, title, tempo, flats });
    if (result.action === 'resplit') {
      change(resplit(song, size));
      toast(`Neu geteilt: ${plural(song.sections.length, 'Abschnitt', 'Abschnitte')}.`);
    }
    if (renamed) go('editor', { songId }); // Tasten neu beschriften
  }

  async function leave(where, params = {}) {
    if (draft.notes.length) {
      const choice = await ask('Der letzte Schritt ist noch nicht gespeichert', null, [['drop', 'Verwerfen'], ['save', 'Speichern', 'primary']]);
      if (!choice) return;
      if (choice === 'save') saveDraft();
    }
    go(where, { songId, ...params });
  }

  function practice() {
    const here = findStep(song, after ?? '')?.section;
    const section = here && playable(song).includes(here) ? here : nextSection(song, store.progressOf(songId)) ?? playable(song)[0];
    leave('practice', { sectionId: section.id });
  }

  // ---- Anhören ----

  function listen() {
    const steps = allSteps(song);
    const here = selected ?? after;
    const first = selected ?? (here ? findStep(song, here).section : song.sections.at(-1)).steps[0].id;
    const timeline = buildTimeline(steps.slice(steps.findIndex((s) => s.id === first)), 'b');
    if (!timeline.events.length) return;
    audio.ready();
    active = null;
    audio.load().then(() => audio.ready()).then(() => {
      if (!open || player.running) return;
      player.start({ ...timeline, from: timeline.start, tempo: song.tempo, sound: true, onEnd: stopListening });
      render();
      const follow = () => {
        if (!player.running) return;
        const { beat } = player;
        const event = timeline.events[eventAt(timeline.events, beat)];
        if (event && event.id !== playing) {
          playing = event.id;
          const mine = event.notes.filter((n) => n.h === hand);
          showNotes(mine.length ? mine : event.notes);
          renderStrip();
          reveal();
        }
        keyboard.show(keysAt(timeline.events, beat, { release: true }));
        drawMap(keysAt(timeline.events, beat));
        requestAnimationFrame(follow);
      };
      follow();
    });
  }

  function stopListening() {
    player.stop();
    playing = null;
    render();
  }

  // ---- Klaviatur-Ausschnitt ----

  function scroll(pos) {
    places[hand] = Math.min(WHITE_KEYS - count, Math.max(0, pos));
    placeKeyboard();
  }

  function showNotes(notes) {
    const range = notesRange(notes);
    if (!range) return;
    const pos = places[hand];
    if (range[0] < pos || range[1] > pos + count - 1) scroll(Math.round((range[0] + range[1] + 1 - count) / 2));
  }

  function placeKeyboard() {
    keyboard.scrollTo(places[hand]);
    if (!player.running) drawMap(shownKeys());
  }

  const drawMap = (keys) => minimap.draw([{ pos: places[hand], count }], keys);
  const shownKeys = () => new Map(current().notes.map((n) => [n.m, { hand: n.h, finger: n.f, state: n.m === active ? 'pick' : 'now' }]));

  const observer = new ResizeObserver(() => {
    const width = board.clientWidth;
    count = Math.min(18, Math.max(7, Math.round(width / KEY_WIDTH)));
    for (const key of ['r', 'l']) places[key] = Math.min(WHITE_KEYS - count, places[key]);
    keyboard.fit(width, count);
    placeKeyboard();
  });
  observer.observe(board);

  // ---- Anzeige ----

  function renderBar() {
    if (player.running) {
      return bar.replaceChildren(h('h1', {}, song.title), button('Stopp', stopListening, { symbol: 'stop', kind: 'primary' }));
    }
    if (!selected) {
      return bar.replaceChildren(
        iconButton('back', 'Zurück', () => leave('song')),
        h('h1', { class: 'title' }, h('button', { type: 'button', onclick: songMenu }, h('span', {}, song.title), icon('options'))),
        button('Rückgängig', goBack, { symbol: 'undo', disabled: !undo.length }),
        button('Anhören', listen, { symbol: 'play', disabled: !song.sections.length }),
        button('Üben', practice, { kind: 'primary', disabled: !playable(song).length }));
    }
    const at = findStep(song, selected);
    const steps = allSteps(song);
    const index = steps.findIndex((s) => s.id === selected);
    const twoHands = { r: 'l', l: 'r' };
    return bar.replaceChildren(
      h('h1', {}, `Schritt ${index + 1}`),
      h('div', { class: 'actions' },
        iconButton('left', 'Schritt nach vorn schieben', () => { change(moveStep(song, selected, -1)); reveal(); }, { disabled: index === 0 }),
        iconButton('right', 'Schritt nach hinten schieben', () => { change(moveStep(song, selected, 1)); reveal(); }, { disabled: index === steps.length - 1 }),
        iconButton('trash', 'Schritt löschen', () => {
          const id = selected;
          selected = null;
          if (after === id) after = null;
          change(removeStep(song, id));
          toast('Schritt gelöscht. „Rückgängig“ holt ihn zurück.');
        }, { kind: 'danger' }),
        button('Einfügen', () => insertAfter(selected), { title: 'Neuen Schritt danach einfügen' }),
        button('Kopieren', () => {
          const copy = copyStep(song, selected);
          selected = copy.id;
          change(copy.song);
          reveal();
        }),
        at.step.notes.length > 0 && button('Hand tauschen', () => {
          hand = twoHands[at.step.notes[0].h];
          change(updateStep(song, selected, { notes: at.step.notes.map((n) => ({ ...n, h: twoHands[n.h] })) }));
        }),
        at.i > 0 && button('Neuer Abschnitt', () => change(splitBefore(song, selected)), { title: 'Ab hier beginnt ein neuer Abschnitt' })));
  }

  const names = (notes, h1) => notes.filter((n) => n.h === h1).map((n) => noteName(n.m, song.flats)).join(' ');
  const lines = (notes) => ['r', 'l'].map((x) => [x, names(notes, x)]).filter(([, text]) => text)
    .map(([x, text]) => h('span', { class: 'line', 'data-hand': x }, text));

  function card(step, number) {
    const state = step.id === playing ? ' playing' : step.id === selected ? ' selected' : '';
    return h('button', { type: 'button', class: `step${state}`, 'data-id': step.id, onclick: () => select(step.id === selected ? null : step.id) },
      h('small', {}, String(number), step.len !== null && h('i', {}, lengthLabel(step.len))),
      step.notes.length ? lines(step.notes) : h('span', { class: 'line rest' }, 'Pause'));
  }

  function draftCard() {
    const here = !selected && !player.running;
    return h('button', {
      type: 'button', class: `step new${here ? ' selected' : ''}`,
      onclick: () => (selected ? insertAfter(null) : null), 'aria-label': 'Neuer Schritt',
    }, h('small', {}, 'neu'), draft.notes.length ? lines(draft.notes) : icon('plus'));
  }

  const drawn = new WeakMap(); // Abschnitt → { key, el }

  /** Baut nur die Abschnitte neu, in denen sich etwas geändert hat. Sonst wird Tippen bei langen Liedern zäh. */
  function renderStrip() {
    let number = 0;
    const last = song.sections.at(-1);
    const roomAtEnd = last && sectionBeats(last) < SECTION_BEATS;
    const groups = song.sections.map((section, i) => {
      const first = number;
      number += section.steps.length;
      const inside = (id) => (section.steps.some((s) => s.id === id) ? id : null);
      const withDraft = after ? inside(after) !== null : section === last && roomAtEnd;
      const key = JSON.stringify([i, first, inside(selected), inside(playing), withDraft && [after, selected, player.running, draft.notes]]);
      if (drawn.get(section)?.key !== key) {
        const el = h('section', {},
          h('button', { type: 'button', class: 'group', onclick: () => sectionMenu(section, i + 1) }, `Abschnitt ${i + 1}`, icon('dots')),
          h('div', { class: 'steps' },
            section.steps.map((step, k) => [card(step, first + k + 1), step.id === after && draftCard()]),
            withDraft && !after && draftCard()));
        drawn.set(section, { key, el });
      }
      return drawn.get(section).el;
    });
    if (!after && !roomAtEnd) {
      groups.push(h('section', {}, h('span', { class: 'group' }, `Abschnitt ${song.sections.length + 1}`), h('div', { class: 'steps' }, draftCard())));
    }
    if (!song.sections.length && !draft.notes.length) {
      groups.push(h('p', { class: 'intro' }, 'Tipp unten eine Taste an, bei einem Akkord mehrere, und dann auf „Speichern“. Der Punkt zeigt das mittlere C.'));
    }
    groups.forEach((el, i) => {
      const old = strip.children[i];
      if (!old) strip.append(el);
      else if (old !== el) old.replaceWith(el);
    });
    while (strip.children.length > groups.length) strip.lastChild.remove();
  }

  function reveal() {
    const el = strip.querySelector('.playing') ?? strip.querySelector('.selected');
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  function renderTools() {
    const { notes, len } = current();
    const target = notes.find((n) => n.m === active);
    tools.replaceChildren(
      segments([['l', HAND.l], ['r', HAND.r]], hand, setHand, { label: 'Hand', kind: 'hands' }),
      h('div', { class: 'fingers', role: 'group', 'aria-label': 'Finger' },
        h('span', {}, h('span', { class: 'word' }, 'Finger'), target && h('b', { 'data-hand': target.h }, ` ${noteName(target.m, song.flats)}`)),
        [1, 2, 3, 4, 5].map((f) => h('button', {
          type: 'button', disabled: !target, 'aria-pressed': String(target?.f === f), 'data-hand': target?.h, onclick: () => setFinger(f),
        }, String(f)))),
      h('button', { type: 'button', class: 'btn length', onclick: chooseLength }, h('small', {}, 'Länge'), h('b', {}, len === null ? '–' : lengthLabel(len))),
      ...(selected
        ? [button('Fertig', () => select(null), { kind: 'primary save', symbol: 'check' })]
        : [button('Pause', () => saveDraft([]), { disabled: notes.length > 0 }),
          button('Speichern', () => saveDraft(), { kind: 'primary save', disabled: !notes.length })]));
    for (const el of tools.querySelectorAll('button')) el.disabled ||= player.running;
  }

  function render() {
    renderBar();
    renderStrip();
    renderTools();
    if (!player.running) keyboard.show(shownKeys());
    placeKeyboard();
  }

  const onhide = () => document.visibilityState === 'hidden' && player.running && stopListening();
  document.addEventListener('visibilitychange', onhide);
  keepAwake(true);
  audio.wanted = true;
  audio.load();
  render();
  strip.scrollLeft = strip.scrollWidth;

  return () => {
    open = false;
    player.stop();
    audio.rest();
    keepAwake(false);
    document.removeEventListener('visibilitychange', onhide);
    observer.disconnect();
  };
}
