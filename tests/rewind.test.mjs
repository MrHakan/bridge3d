import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { recordInputs, replayInputs, rewindStep, keepRuns, stepIndex, REWIND_GUIDE } from '../js/rewind.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const OPTS = { seed: 7, density: 'moderate', visibility: 'clear', sea: 'moderate' };

/** Everything a run is, to compare two of them: her, every ship, the judges and the record. */
function picture(s) {
  const r = (v) => Math.round(v * 1e6) / 1e6;
  return JSON.stringify({
    t: s.time, result: s.result?.kind ?? null,
    own: [s.own.e, s.own.n, s.own.heading, s.own.speed, s.own.rudder, s.own.engine, s.own.telegraph].map(r),
    steer: [s.steering.mode, s.steering.setHeading, s.steering.tiller],
    traffic: s.traffic.ships.map((t) => [t.id, r(t.e), r(t.n), r(t.heading), r(t.speed)]),
    tracks: s.tracks().map((t) => [t.id, r(t.e ?? 0), r(t.n ?? 0)]),
    stats: { ...s.stats, closest: r(s.stats.closest) },
    samples: s.record.samples.length, events: s.record.events.map((e) => [e.t, e.kind, e.text]),
    encounters: JSON.stringify(s.encounters, (k, v) => (typeof v === 'number' ? r(v) : v instanceof Map ? [...v] : v))
  });
}

/** A watch on the bridge: orders, the autopilot, the NFU tiller held, an acquisition, a whistle, a note. */
const scripted = new WeakMap();
function drive(s, untilS) {
  const script = [
    [0, () => s.setTelegraph(2)],
    [40, () => s.setHelm(5)],
    [55, () => s.setHelm(0)],
    [100, () => { s.steering.setMode('auto'); s.steering.setTo(s.own.heading); }],
    [180, () => s.steering.turnBy(-3)],
    [230, () => { s.steering.setMode('nfu'); s.steering.tiller = 1; }],
    [233, () => { s.steering.tiller = 0; }],
    [260, () => { s.setHelm(0); s.steering.setMode('auto'); s.steering.setTo(s.record.samples[0]?.hdg ?? s.own.heading); }],
    [300, () => { const t = s.traffic.ships.find((x) => x.alive !== false); if (t) s.acquire(t.e, t.n, 400); }],
    [330, () => { s.whistle('S'); s.setFogProgramme('way'); }],
    [360, () => s.record.event(s.time, 'note', 'Master called to the bridge.')],
    [420, () => s.setTelegraph(1)],
    [480, () => s.steering.turnBy(2)]
  ];
  // Called again, the watch goes on where it was.
  let i = scripted.get(s) ?? 0;
  while (s.time < untilS - 1e-9 && !s.result) {
    while (i < script.length && script[i][0] <= s.time + 1e-9) script[i++][1]();
    s.advance(STEP);
  }
  scripted.set(s, i);
}

test('rewind: a run made again from its seed and its log comes back exactly, step for step', () => {
  const a = createSession(istanbul, OPTS);
  recordInputs(a);
  drive(a, 600);
  assert.equal(a.result, null, `${a.result?.text} at ${a.time}`);
  const log = a.inputs.log;
  assert.ok(log.length >= 15, `${log.length} inputs`);
  assert.ok(log.some(([, k]) => k === '=steering.tiller') && log.some(([, k]) => k === 'steering.setTo') && log.some(([, k]) => k === 'record.event'));
  // The helm in AUTO takes her into hand steering: one input, not the mode change it makes as well.
  assert.deepEqual(log.filter(([, k]) => k === 'steering.setMode').map(([, , [m]]) => m), ['auto', 'nfu', 'auto']);

  // Back to 5 minutes, then on with the same orders: the same run.
  const b = createSession(istanbul, OPTS);
  recordInputs(b);
  const K = rewindStep(600, 300);
  assert.equal(K, 300 / STEP);
  replayInputs(b, log, K);
  assert.equal(stepIndex(b), K);
  assert.equal(b.time, 300);
  replayInputs(b, log, 600 / STEP);
  assert.equal(picture(b), picture(a));
  // Up to, not at, the end: the same inputs (the field switches read at her first step after them).
  assert.deepEqual(b.inputs.log, log.filter(([k]) => k < 600 / STEP), 'her own log is the run\'s again');
});

test('rewind: at the moment, the run stands as it stood then, and a different order makes a different run', () => {
  const a = createSession(istanbul, OPTS);
  recordInputs(a);
  drive(a, 240);
  const at240 = picture(a);
  drive(a, 600);
  const b = createSession(istanbul, OPTS);
  recordInputs(b);
  replayInputs(b, a.inputs.log, 240 / STEP);
  assert.equal(picture(b), at240);
  // Her log holds nothing from after the moment: the branch's own orders follow.
  assert.ok(b.inputs.log.every(([k]) => k < 240 / STEP));
  b.setHelm(-20);
  while (b.time < 600 && !b.result) b.advance(STEP);
  assert.notEqual(picture(b), picture(a));
  assert.ok(Math.hypot(b.own.e - a.own.e, b.own.n - a.own.n) > 50, 'she went another way');
});

test('rewind: where to go back to, and the runs kept for the debrief', () => {
  assert.equal(rewindStep(500), Math.floor((500 - REWIND_GUIDE.backS) / STEP));
  assert.equal(rewindStep(60), 0);
  const run = (n) => ({ record: { n }, result: { kind: 'collision' }, stats: { closest: n } });
  let s = run(1);
  for (let k = 2; k <= 5; k++) {
    const next = run(k);
    next.runs = keepRuns(s, `Run ${k - 1}`);
    s = next;
  }
  assert.equal(s.runs.length, REWIND_GUIDE.maxRuns - 1);
  assert.deepEqual(s.runs.map((r) => r.label), ['Run 3', 'Run 4']);
  assert.equal(s.runs.at(-1).record.n, 4);
});
