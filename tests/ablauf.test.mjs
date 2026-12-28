// Prüft Ablauf und Ton ohne Browser: mit einer nachgestellten Uhr und einem nachgestellten Lautsprecher.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from '../tools/build-sw.mjs';
import { buildTimeline } from '../js/timeline.js';
import { Player } from '../js/player.js';

const steps = (...list) => list.map(([m, len, h = 'r'], i) => ({ id: `s${i}`, len, notes: m ? [{ m, h, f: null }] : [] }));

/** Uhr zum Vorspulen. Die Ton-Uhr geht um 7 Sekunden anders als die Anzeige-Uhr. */
function rig(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const state = { time: 100, shift: 7, played: [], silenced: 0 };
  const audio = {
    get now() { return state.time + state.shift; },
    note: (m, { when, duration }) => state.played.push({ m, at: when - state.shift, made: state.time, duration }),
    click: (when) => state.played.push({ m: 'klick', at: when - state.shift, made: state.time }),
    silence: () => { state.silenced += 1; },
  };
  const player = new Player(audio, () => state.time);
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds / 0.03); i++) {
      state.time += 0.03;
      t.mock.timers.tick(30);
    }
  };
  return { state, player, run };
}
const close = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-6, `${text}: ${a} statt ${b}`);

test('Vorspielen: jeder Ton kommt genau im Takt und wird rechtzeitig eingeplant', (t) => {
  const { state, player, run } = rig(t);
  const timeline = buildTimeline(steps([60, 1], [62, 0.5], [64, 0.5], [null, 1], [65, 2]));
  let ended = 0;
  player.start({ ...timeline, from: 0, tempo: 90, sound: true, onEnd: () => { ended += 1; } });
  run(6);
  assert.deepEqual(state.played.map((p) => p.m), [60, 62, 64, 65]);
  const beat = 60 / 90;
  [0, 1, 1.5, 3].forEach((b, i) => close(state.played[i].at, 100.5 + b * beat, `Ton ${i}`));
  [1, 0.5, 0.5, 2].forEach((b, i) => close(state.played[i].duration, b * beat, `Länge ${i}`));
  for (const p of state.played) assert.ok(p.at - p.made > 0.1, 'mit Vorlauf eingeplant');
  assert.equal(ended, 1);
  assert.equal(player.running, false);
});

test('Einzählen: vier Klicks, dann laufen Klick und Töne zusammen los', (t) => {
  const { state, player, run } = rig(t);
  const timeline = buildTimeline(steps([60, 1], [62, 1]));
  player.start({ ...timeline, from: 0, tempo: 60, sound: true, click: true, countIn: 4 });
  close(player.beat, -4.5, 'Anfang');
  run(8);
  assert.deepEqual(state.played.map((p) => [p.m, Math.round((p.at - 104.5) * 100) / 100]),
    [['klick', -4], ['klick', -3], ['klick', -2], ['klick', -1], [60, 0], ['klick', 0], [62, 1], ['klick', 1]]);
});

test('Tempo mittendrin ändern: es geht an derselben Stelle weiter', (t) => {
  const { state, player, run } = rig(t);
  const timeline = buildTimeline(steps([60, 1], [62, 1], [64, 1], [65, 1]));
  player.start({ ...timeline, from: 0, tempo: 60, sound: true });
  run(1.5);
  const before = player.beat;
  player.setTempo(120);
  close(player.beat, before, 'Stelle');
  run(3);
  const at = state.played.map((p) => p.at);
  close(at[1] - at[0], 1, 'vorher ein Schlag pro Sekunde');
  close(at[3] - at[2], 0.5, 'danach zwei');
});

test('Stopp schaltet stumm und plant nichts mehr ein', (t) => {
  const { state, player, run } = rig(t);
  player.start({ ...buildTimeline(steps([60, 1], [62, 1], [64, 1])), from: 0, tempo: 60, sound: true });
  run(1);
  player.stop();
  const count = state.played.length;
  run(5);
  assert.equal(state.played.length, count);
  assert.equal(state.silenced, 1);
});

test('War die App kurz eingefroren, kommt Verpasstes nicht auf einen Schlag', (t) => {
  const { state, player, run } = rig(t);
  player.start({ ...buildTimeline(steps([60, 1], [62, 1], [64, 1], [65, 1], [67, 1], [69, 1])), from: 0, tempo: 60, sound: true });
  run(0.6);
  state.time += 3.7;
  run(3);
  assert.deepEqual(state.played.map((p) => p.m), [60, 67, 69]);
});

test('Springt die Ton-Uhr, zum Beispiel nach einem Anruf, bleibt der Takt richtig', (t) => {
  const { state, player, run } = rig(t);
  player.start({ ...buildTimeline(steps([60, 1], [62, 1], [64, 1])), from: 0, tempo: 60, sound: true });
  run(1);
  state.shift = -90; // neue Ton-Uhr
  run(3);
  close(state.played[2].at - state.played[0].at, 2, 'Abstand');
});

// ---- Ton ----

class Param {
  value = 1;
  setValueAtTime() {}
  setTargetAtTime() {}
  exponentialRampToValueAtTime() {}
  cancelScheduledValues() {}
}
/** Gerade so viel AudioContext, dass audio.js läuft. `sleepy`: wacht nicht auf. */
class FakeContext {
  static made = [];
  static sleepy = false;
  state = 'suspended';
  frozen = null;
  started = [];
  begin = performance.now();
  destination = {};
  constructor() { FakeContext.made.push(this); }
  get currentTime() { return this.frozen ?? (performance.now() - this.begin) / 1000; }
  async resume() {
    if (FakeContext.sleepy) return new Promise(() => {});
    this.state = 'running';
  }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
  #node = () => ({ gain: new Param(), frequency: new Param(), playbackRate: new Param(), threshold: new Param(), ratio: new Param(), attack: new Param(), release: new Param(),
    connect: (next) => next, disconnect() {}, start: (when) => this.started.push(when), stop() {} });
  createGain = this.#node;
  createOscillator = this.#node;
  createBufferSource = this.#node;
  createDynamicsCompressor = this.#node;
}

test('Ton: wacht auf, schläft ein, und fängt neu an, wenn er festhängt', async (t) => {
  globalThis.window = { AudioContext: FakeContext };
  const { audio } = await import('../js/audio.js');
  let clock = 1000;
  t.mock.method(performance, 'now', () => clock);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ready = async () => {
    const result = audio.ready();
    for (let i = 0; i < 5; i++) await null;
    t.mock.timers.tick(700);
    return result;
  };
  const { made } = FakeContext;

  assert.equal(await ready(), true);
  audio.note(60);
  assert.ok(made[0].started.length > 0);
  clock += 1000;
  assert.equal(await ready(), true);
  assert.equal(made.length, 1, 'läuft normal, also kein Neuanfang');

  // Läuft angeblich, aber die Ton-Uhr steht
  made[0].frozen = 5;
  clock += 1000;
  await ready();
  clock += 1000;
  assert.equal(await ready(), true);
  assert.equal(made.length, 2);
  assert.equal(made[0].state, 'closed');

  // Schlafen und normal weiter
  audio.sleep();
  const count = made[1].started.length;
  audio.note(60);
  assert.equal(made[1].started.length, count, 'im Schlaf wird nichts aufgestaut');
  clock += 60_000;
  assert.equal(await ready(), true);
  assert.equal(made.length, 2);

  // Wacht gar nicht mehr auf: nach drei Sekunden neu
  audio.sleep();
  FakeContext.sleepy = true;
  assert.equal(await ready(), false);
  clock += 1000;
  assert.equal(await ready(), false);
  assert.equal(made.length, 2, 'langsame Kopfhörer bekommen Zeit');
  FakeContext.sleepy = false;
  clock += 2500;
  assert.equal(await ready(), true);
  assert.equal(made.length, 3);
});

test('sw.js passt zu den Dateien (sonst: npm run build)', async () => {
  assert.equal(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), await build());
});
