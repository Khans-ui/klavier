import { audio } from '../audio.js';
import { Player } from '../player.js';
import { GOAL, PHASES, nextSection, openPhase, phaseState, phasesOf, playable, recordRun } from '../progress.js';
import { go } from '../router.js';
import { TEMPO, allSteps } from '../song.js';
import { Stage } from '../stage.js';
import { store } from '../store.js';
import { buildTimeline } from '../timeline.js';
import { button, h, iconButton, segments, stepper } from '../ui.js';
import { keepAwake } from '../wakelock.js';
import { dots } from './song.js';

const COUNT_IN = 4;
const SITS = { r: 'Die rechte Hand sitzt!', l: 'Die linke Hand sitzt!', b: 'Beide Hände sitzen!' };
const NEXT = { r: 'Weiter mit rechts', l: 'Weiter mit links', b: 'Jetzt beide zusammen' };

/** Üben: ein Abschnitt (`sectionId`) oder das ganze Lied. Mit `play` wird gleich vorgespielt, und zwar mit beiden Händen. */
export function practiceView(root, { songId, sectionId = null, play = false }) {
  const song = store.songs.get(songId);
  const sections = song ? playable(song) : [];
  const number = sections.findIndex((s) => s.id === sectionId) + 1;
  if (!sections.length || (sectionId && !number)) return void go('library');

  const steps = sectionId ? sections[number - 1].steps : allSteps(song);
  const phases = phasesOf(steps);
  const player = new Player(audio);
  const stage = new Stage({ flats: song.flats, onKey: (m) => audio.tap(m) });

  let progress = store.progressOf(songId);
  let phase = openPhase(progress, steps) ?? phases.at(-1);
  let afterwards = phase; // welche Hand nach dem Vorspielen dran ist
  if (play) phase = phases.at(-1);
  let { mode } = store.settings;
  let { tempo } = song;
  let timeline = null;
  let index = 0; // beim Warten: der wievielte Schritt gerade dran ist
  // ready: bereit oder mitten im Warten, run: läuft im Tempo, listen: Vorspielen, ask: Frage, praise: geschafft, left: Ansicht zu
  let state = 'ready';

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Hand' });
  const modes = segments([['wait', 'Warten'], ['tempo', 'Tempo']], mode, setMode, { label: 'Art zu üben' });
  const side = h('aside', { class: 'side' });
  const count = h('div', { class: 'count', 'aria-hidden': 'true' });
  const message = h('p', { class: 'message', role: 'status' });
  const overlay = h('div', { class: 'overlay', hidden: true });

  root.append(
    h('header', { class: 'bar' },
      iconButton('close', 'Üben beenden', leave),
      h('h1', {}, sectionId ? [h('span', { class: 'long' }, 'Abschnitt '), `${number}`, h('small', {}, ` von ${sections.length}`)] : 'Ganzes Lied'),
      chips, modes),
    h('main', { class: 'practice' }, h('div', { class: 'stage-box' }, stage.el, count, message), side, overlay),
    h('p', { class: 'turn' }, 'Dreh das iPhone quer, dann sind die Tasten größer. Dreht sich nichts, schalte im Kontrollzentrum das Schloss mit dem Pfeil aus.'));

  // Ein Tipp in die Balken zählt auch als „Weiter“
  stage.row.addEventListener('click', (e) => e.target.classList.contains('fall') && step());

  function setMode(next) {
    mode = next;
    store.set('mode', mode);
    restart();
  }

  function setPhase(next) {
    phase = next;
    restart();
  }

  function restart(note = '') {
    player.stop();
    state = 'ready';
    index = 0;
    timeline = buildTimeline(steps, phase);
    stage.load(timeline, phase);
    render();
    say(note);
  }

  function say(text) {
    message.textContent = text;
    message.classList.remove('on');
    if (!text) return;
    void message.offsetWidth; // Einblendung neu starten
    message.classList.add('on');
  }

  function step() {
    if (state !== 'ready' || mode !== 'wait') return;
    index += 1;
    say('');
    if (index >= timeline.events.length) return finish();
    stage.goTo(timeline.events[index].t);
    render();
  }

  /** Lässt die Zeitachse laufen, zum Mitspielen oder zum Vorspielen. */
  async function roll(next, options) {
    state = next;
    render();
    say('');
    await audio.ready();
    if (state !== next) return; // inzwischen abgebrochen
    player.start({ ...timeline, from: timeline.start, tempo, ...options });
    stage.follow(() => {
      const { beat } = player;
      const left = timeline.start - beat;
      count.textContent = options.countIn && left > 0 && left <= COUNT_IN ? COUNT_IN + 1 - Math.ceil(left) : '';
      return beat;
    });
  }

  function run() {
    roll('run', { click: store.settings.click, sound: store.settings.along, countIn: COUNT_IN, onEnd: finish });
  }

  async function listen(next = phase) {
    afterwards = next;
    restart();
    audio.ready(); // gleich hier, solange der Tipp noch zählt
    if (!audio.loaded) say('Klang wird geladen …');
    await audio.load();
    if (state === 'ready') roll('listen', { sound: true, onEnd: stopListening });
  }

  function stopListening() {
    setPhase(afterwards);
  }

  function finish() {
    state = 'ask';
    stage.goTo(timeline.end + 0.01);
    render();
  }

  function answer(clean) {
    const before = phaseState(progress, steps, phase);
    progress = recordRun(progress, steps, phase, clean);
    store.saveProgress(songId, progress);
    const after = phaseState(progress, steps, phase);
    if (after.done && !before.done) {
      state = 'praise';
      return render();
    }
    if (after.done) return restart(clean ? 'Sauber!' : 'Macht nichts, das sitzt trotzdem.');
    restart(clean ? `${after.streak} von ${GOAL} geschafft` : 'Noch mal von vorn');
  }

  function failed() {
    if (!phaseState(progress, steps, phase).done) {
      progress = recordRun(progress, steps, phase, false);
      store.saveProgress(songId, progress);
    }
    restart('Noch mal von vorn');
  }

  function setTempo(value) {
    tempo = value;
    player.setTempo(value);
    store.saveSong({ ...store.songs.get(songId), tempo });
  }

  function leave() {
    go('song', { songId });
  }

  // ---- Anzeige ----

  const listenButton = () => button('Vorspielen', () => listen(), { symbol: 'play' });
  const tempoControl = () => stepper({ value: tempo, min: TEMPO.min, max: TEMPO.max, step: 5, label: 'Tempo', onchange: setTempo });

  const toggle = (key, label) => h('button', {
    type: 'button', class: 'toggle', 'aria-pressed': String(store.settings[key]),
    onclick: (e) => {
      store.set(key, !store.settings[key]);
      e.currentTarget.setAttribute('aria-pressed', String(store.settings[key]));
    },
  }, h('i'), label);

  function sideContent() {
    if (state === 'listen') return [button('Stopp', stopListening, { kind: 'primary huge', symbol: 'stop' }), tempoControl()];
    if (state === 'run') return [button('Verspielt', failed, { kind: 'huge', symbol: 'again' })];
    if (state !== 'ready') return [];
    if (mode === 'tempo') {
      return [button('Start', run, { kind: 'primary huge', symbol: 'play' }), tempoControl(),
        h('div', { class: 'toggles' }, toggle('click', 'Klick'), toggle('along', 'Töne')), listenButton()];
    }
    return [h('p', { class: 'where' }, `${index + 1} von ${timeline.events.length}`),
      button('Weiter', step, { kind: 'primary huge', symbol: 'right' }),
      button('Verspielt', failed, { symbol: 'again' }),
      listenButton()];
  }

  function overlayContent() {
    if (state === 'ask') {
      return [h('h2', {}, 'Ohne Fehler geschafft?'),
        h('div', { class: 'choices' },
          button('Nein', () => answer(false), { kind: 'huge' }),
          button('Ja', () => answer(true), { kind: 'primary huge' }))];
    }
    if (state !== 'praise') return null;
    const nextPhase = openPhase(progress, steps);
    if (nextPhase) return praise(SITS[phase], NEXT[nextPhase], () => setPhase(nextPhase));
    if (!sectionId) return praise('Das ganze Lied sitzt!', 'Zur Übersicht', leave);
    const following = nextSection(song, progress);
    const title = `Abschnitt ${number} sitzt!`;
    if (!following) return praise(title, 'Ganzes Lied üben', () => go('practice', { songId }));
    return praise(title, `Weiter mit Abschnitt ${sections.indexOf(following) + 1}`, () => go('practice', { songId, sectionId: following.id }));
  }

  const praise = (title, label, onclick) => [
    h('div', { class: 'big-dots' }, dots({ streak: GOAL, done: true })),
    h('h2', {}, title),
    h('div', { class: 'choices' }, button('Übersicht', leave), button(label, onclick, { kind: 'primary big' }))];

  function render() {
    chips.replaceChildren(...phases.map((p) => h('button', {
      type: 'button', class: 'chip', 'data-hand': p, 'aria-pressed': String(p === phase), onclick: () => setPhase(p),
    }, PHASES[p], dots(phaseState(progress, steps, p)))));
    const busy = state === 'run' || state === 'listen';
    for (const el of [...chips.children, ...modes.children]) el.disabled = busy;
    side.replaceChildren(...sideContent().filter(Boolean));
    const content = overlayContent();
    overlay.hidden = !content;
    overlay.replaceChildren(...(content ?? []));
    if (state !== 'run') count.textContent = '';
  }

  // Tastatur und Fußpedale mit Bluetooth melden sich als Tasten
  const onkey = (e) => {
    if (document.querySelector('dialog') || !['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) return;
    if (e.target.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    e.preventDefault();
    if (!e.repeat) step();
  };
  const onhide = () => {
    if (document.visibilityState !== 'hidden') return;
    if (state === 'listen') stopListening();
    if (state === 'run') restart();
  };
  document.addEventListener('keydown', onkey);
  document.addEventListener('visibilitychange', onhide);
  keepAwake(true);
  audio.wanted = true;
  audio.load();
  restart();
  if (play) listen(afterwards);

  return () => {
    state = 'left';
    player.stop();
    audio.rest();
    stage.destroy();
    keepAwake(false);
    document.removeEventListener('keydown', onkey);
    document.removeEventListener('visibilitychange', onhide);
  };
}
