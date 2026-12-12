// The echo sounder (js/sounder.js): the references, the scale, gain and aeration, the alarm,
// and the setup drill in a session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, SESSION_DEFAULTS } from '../js/sim.js';
import {
  createSounder, transducers, draughtAt, sounderRows, alarmBelowKeel, inUnit,
  SOUNDER_DRILLS, SOUNDER_GUIDE, SOUNDER_RANGES
} from '../js/sounder.js';
import { KEEL_GUIDE } from '../js/keel.js';
import { briefing, assess } from '../js/exercise.js';
import { ACTIONS } from '../js/input.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };

const XDCR = { fwd: { x: 70, fromStem: 30 }, aft: { x: -60, fromStern: 40 }, keel: 0.2 };
const DRAUGHTS = { fwd: 9.1, aft: 9.6 };
/** A set over a flat bottom: `depth` below each transducer, stepped `secs`. */
function bench(o = {}) {
  let t = 0;
  const events = [];
  const snd = createSounder({ seed: 7, xdcr: XDCR, static: DRAUGHTS, seabed: 'sand', record: { event: (at, kind, text) => events.push({ at, kind, text }) }, clock: () => t, ...o });
  const b = {
    snd, events,
    run(secs, input = {}) {
      for (let i = 0; i < secs / 0.25; i++) {
        snd.step(0.25, { fwd: 20, aft: 20, stwKn: 10, engine: 0.5, sea: 'calm', loading: 'loaded', ...input });
        t += 0.25;
      }
    },
    get t() { return t; }
  };
  return b;
}

test('sounder: off by default, a choice in the setup, and a key of its own', () => {
  assert.equal(SESSION_DEFAULTS.sounder, 'off');
  assert.deepEqual(Object.keys(SOUNDER_DRILLS), ['off', 'drill']);
  const a = ACTIONS.find((x) => x.id === 'sounder');
  assert.deepEqual(a.keys, ['u']);
  const taken = ACTIONS.filter((x) => x.id !== 'sounder' && x.keys.includes('u'));
  assert.equal(taken.length, 0, 'U is not another action\'s key');
});

test('sounder: transducers from the ship, and the static draught along her', () => {
  const spec = { L: 200 };
  const x = transducers(spec, 42);
  assert.deepEqual(x, transducers(spec, 42), 'the same seed, the same set');
  assert.equal(x.fwd.fromStem, 30);
  assert.equal(x.aft.fromStern, 40);
  assert.equal(x.fwd.x, 70);
  assert.equal(x.aft.x, -60);
  assert.ok(x.keel >= 0.15 && x.keel <= 0.5);
  const c = { L: 200, mean: 10, trim: 1, fwd: 9.5, aft: 10.5 };
  assert.ok(Math.abs(draughtAt(c, 100) - c.fwd) < 1e-9);
  assert.ok(Math.abs(draughtAt(c, -100) - c.aft) < 1e-9);
  assert.equal(draughtAt(c, 0), 10);
});

test('sounder: the depth in the reference set: below the transducer, the keel or the surface', () => {
  const b = bench();
  b.run(5);
  const S = b.snd.settings;
  assert.equal(S.ref, 'DBK', 'set up for the passage');
  let r = b.snd.reading();
  assert.ok(r.ok);
  assert.ok(Math.abs(r.value - (20 - XDCR.keel)) < 1e-9);
  b.snd.set('ref', 'DBT');
  assert.equal(b.snd.reading().value, 20);
  b.snd.set('ref', 'DBS');
  // Below the surface: the transducer sits the keel offset above the keel, the draught's.
  assert.ok(Math.abs(b.snd.reading().value - (20 + S.draft - S.keel)) < 1e-9);
  // A wrong draught entered reads wrong: the set only knows what it is told.
  b.snd.set('draft', 5);
  assert.ok(Math.abs(b.snd.reading().value - (25 - XDCR.keel)) < 1e-9);
  assert.equal(b.snd.set('ref', 'XYZ'), false);
  assert.equal(b.snd.set('draft', 'deep'), false);
  assert.equal(inUnit(20, 'ft'), '66');
  assert.equal(inUnit(18.288, 'fm'), '10.0');
});

test('sounder: a manual scale loses a deeper bottom; AUTO keeps it on the scale', () => {
  const b = bench();
  b.snd.set('range', 10);
  b.run(1, { fwd: 15 });
  assert.deepEqual(b.snd.reading(), { ok: false, why: 'offscale' });
  b.snd.set('range', 'auto');
  b.run(1, { fwd: 15 });
  assert.ok(b.snd.reading().ok);
  assert.equal(b.snd.range(), 20);
  b.run(1, { fwd: 90 });
  assert.equal(b.snd.range(), 200, 'up as the bottom leaves the scale');
  b.run(1, { fwd: 25 });
  assert.equal(b.snd.range(), 50, 'down once it fits the next with room');
  assert.ok(SOUNDER_RANGES.includes(20) && SOUNDER_RANGES.includes(200), 'MSC.74(69): 20 m and 200 m scales');
});

test('sounder: too little gain loses a soft bottom; the low frequency reaches deeper', () => {
  const b = bench({ seabed: 'mud' });
  b.snd.set('range', 'auto');
  b.run(1, { fwd: 200 });
  assert.equal(b.snd.reading().why, 'weak', '200 kHz in 200 m over mud at 60 % gain');
  b.snd.set('freq', 50);
  assert.ok(b.snd.reading().ok, '50 kHz holds it');
  b.snd.set('gain', 0);
  assert.equal(b.snd.reading().why, 'weak');
  b.snd.set('gain', 250);
  assert.equal(b.snd.settings.gain, 100, 'gain within 0…100 %');
});

test('sounder: going astern blanks the aft transducer with the wash; the forward one still reads', () => {
  const b = bench();
  b.run(3, { engine: -0.8, stwKn: 0 });
  b.snd.set('xdcr', 'aft');
  assert.deepEqual(b.snd.reading(), { ok: false, why: 'aeration' });
  b.snd.set('xdcr', 'fwd');
  assert.ok(b.snd.reading().ok);
  // A ballasted bow pitching in a rough sea brings the air under the forward one.
  b.run(3, { sea: 'rough', loading: 'ballast' });
  assert.ok(b.snd.now.fwd.a > b.snd.now.aft.a);
});

test('sounder: the shallow-depth alarm at the depth shown, with hysteresis; off the chart, no depth', () => {
  const b = bench();
  b.snd.set('alarmAt', 5);
  b.run(1, { fwd: 6 });
  assert.equal(b.snd.alarm, false);
  b.run(1, { fwd: 5 });
  assert.equal(b.snd.alarm, true, '4.8 m DBK under 5 m');
  b.run(1, { fwd: 5.3 });
  assert.equal(b.snd.alarm, true, 'inside the hysteresis');
  b.run(1, { fwd: 6 });
  assert.equal(b.snd.alarm, false);
  b.run(1, { fwd: 5 });
  b.snd.set('alarmOn', false);
  b.run(1, { fwd: 5 });
  assert.equal(b.snd.alarm, false, 'switched off');
  b.run(1, { fwd: null });
  assert.deepEqual(b.snd.reading(), { ok: false, why: 'nodata' });
  // Losing the bottom holds an alarm sounding: only a sounding clears it, or switching it off.
  b.snd.set('alarmOn', true);
  b.run(1, { fwd: 4 });
  assert.equal(b.snd.alarm, true);
  b.snd.set('gain', 0);
  assert.equal(b.snd.reading().why, 'weak');
  assert.equal(b.snd.alarm, true, 'held with the bottom lost');
  assert.equal(b.snd.lost, true);
  b.snd.set('gain', 60);
  b.run(1, { fwd: 9 });
  assert.equal(b.snd.alarm, false, 'cleared by a sounding');
  // A change of settings acts at once, with no step (paused).
  b.run(1, { fwd: 4 });
  assert.equal(b.snd.alarm, true);
  b.snd.set('alarmOn', false);
  assert.equal(b.snd.alarm, false);
  // Set at 2 m DBK, it sounds 2 m below the keel; in DBT with the keel offset not taken off, short of it.
  const S = { ref: 'DBK', keel: 0.2, draft: 0, alarmAt: KEEL_GUIDE.ukcM };
  assert.ok(Math.abs(alarmBelowKeel(S, 0.2) - KEEL_GUIDE.ukcM) < 1e-9);
  assert.ok(alarmBelowKeel({ ...S, ref: 'DBT' }, 0.2) < KEEL_GUIDE.ukcM);
});

test('sounder: the echogram keeps its history at one column every few seconds', () => {
  const b = bench();
  b.run(60);
  assert.equal(b.snd.columns.length, Math.floor(60 / SOUNDER_GUIDE.columnS));
  b.run(SOUNDER_GUIDE.keepS + 60);
  assert.equal(b.snd.columns.length, Math.ceil(SOUNDER_GUIDE.keepS / SOUNDER_GUIDE.columnS));
  const c = b.snd.columns.at(-1);
  assert.equal(c.fwd.d, 20);
});

test('sounder: the setup drill starts the set as the last watch left it and grades the setup', () => {
  const b = bench({ drill: true });
  const S = b.snd.settings;
  assert.notEqual(S.ref, 'DBK');
  assert.equal(S.alarmOn, false);
  assert.equal(S.unit, 'ft');
  b.run(2);
  assert.equal(b.snd.tasks.filter((t) => t.ok).length, 0, 'nothing right at the start');
  let rows = sounderRows(b.snd, { time: b.t });
  assert.equal(rows[0].pass, null, 'still within the time');
  b.snd.set('unit', 'm');
  b.snd.set('ref', 'DBK');
  b.snd.set('keel', XDCR.keel);
  b.snd.set('draft', DRAUGHTS.fwd);
  b.snd.set('range', 'auto');
  b.snd.set('gain', 60);
  b.snd.set('alarmOn', true);
  b.snd.set('alarmAt', KEEL_GUIDE.ukcM);
  b.run(2);
  assert.ok(b.snd.tasks.every((t) => t.ok && t.doneAt !== null), b.snd.tasks.filter((t) => !t.ok).map((t) => t.id).join());
  assert.equal(b.events.filter((e) => /Echo sounder: .* set\./.test(e.text)).length, b.snd.tasks.length);
  assert.ok(b.events.some((e) => e.text === 'Echo sounder set up.'));
  assert.ok(b.snd.setupAt !== null);
  rows = sounderRows(b.snd, { over: true, time: b.t });
  assert.equal(rows[0].pass, true);
  assert.equal(rows[1].pass, true);
  // The draught of the other transducer is wrong for the one in use.
  b.snd.set('xdcr', 'aft');
  b.run(2);
  rows = sounderRows(b.snd, { over: true, time: b.t });
  assert.equal(rows[1].pass, false);
  assert.match(rows[1].value, /draught/);
  assert.deepEqual(sounderRows(bench().snd), [], 'no rows without the drill');
});

test('sounder: a setting undone before the rest is right is not a setup', () => {
  const b = bench({ drill: true });
  b.snd.set('unit', 'm');
  b.run(2);
  b.snd.set('unit', 'ft');
  for (const [k, v] of [['ref', 'DBK'], ['keel', XDCR.keel], ['draft', DRAUGHTS.fwd], ['range', 'auto'], ['gain', 60], ['alarmOn', true], ['alarmAt', KEEL_GUIDE.ukcM]]) b.snd.set(k, v);
  b.run(2);
  assert.equal(b.snd.setupAt, null);
  assert.equal(sounderRows(b.snd, { over: true, time: b.t })[0].pass, false);
  b.snd.set('unit', 'm');
  assert.ok(b.snd.setupAt !== null, 'set up the moment the last is right');
  // Aeration blanking the bottom leaves the gain unjudged, not right.
  const a = bench({ drill: true });
  a.snd.set('gain', 60);
  a.snd.set('xdcr', 'aft');
  a.run(3, { engine: -0.9, stwKn: 0 });
  assert.equal(a.snd.reading().why, 'aeration');
  assert.equal(a.snd.tasks.find((t) => t.id === 'gain').ok, false);
});

test('sounder: too much gain is not a setup; nor the alarm set in DBT at the keel figure', () => {
  const b = bench({ drill: true });
  for (const [k, v] of [['unit', 'm'], ['ref', 'DBT'], ['range', 'auto'], ['gain', 95], ['alarmOn', true], ['alarmAt', 2], ['draft', DRAUGHTS.fwd]]) b.snd.set(k, v);
  b.run(2);
  const bad = b.snd.tasks.filter((t) => !t.ok).map((t) => t.id).sort();
  assert.deepEqual(bad, ['alarm', 'gain', 'ref']);
});

test('sounder: in a session the transducers read the chart less her draught and squat', () => {
  const s = createSession(istanbul, { seed: 11, density: 'light', sounder: 'drill', mob: 'off', anchor: 'off' });
  assert.ok(s.sounder.drill);
  run(s, 10);
  const d = s.sounder.now.fwd.d;
  const depth = s.sensors().depth;
  assert.ok(d !== null && depth !== null);
  // Under the forward transducer, not amidships: within a few metres of the depth less her draught.
  assert.ok(Math.abs(d - (depth - s.sounder.static.fwd)) < 8, `${d} vs ${depth} − ${s.sounder.static.fwd}`);
  // Exactly: the water under the transducer, less her draught and squat there, plus its height above the keel.
  {
    const own = s.own, h = (own.heading * Math.PI) / 180, x = s.sounder.xdcr.fwd.x, k = s.ukc;
    const e = own.e + Math.sin(h) * x, n = own.n + Math.cos(h) * x;
    const water = -s.seabed(e, n);
    const sq = k.squatStern + (k.squatBow - k.squatStern) * (x / s.keel.L + 0.5);
    const want = water - draughtAt(s.keel, x) - sq + s.sounder.xdcr.keel;
    assert.ok(Math.abs(d - want) < 1e-6, `${d} vs ${want}`);
    for (const [key, v] of [['ref', 'DBK'], ['keel', s.sounder.xdcr.keel], ['gain', 60], ['range', 'auto']]) s.sounder.set(key, v);
    assert.ok(Math.abs(s.sounder.reading().value - (want - s.sounder.xdcr.keel)) < 1e-6, 'DBK: the water under the keel');
  }
  assert.ok(s.sounder.columns.length >= 3);
  const b = briefing(s, { mode: 'training' });
  const ship = Object.fromEntries(b.ship);
  assert.match(ship['Echo sounder'], /abaft the stem/);
  assert.ok(b.tasks.some((t) => /Set up the echo sounder/.test(t)));
  const rows = assess(s, {}).filter((r) => r.id.startsWith('sounder-'));
  assert.equal(rows.length, 2);
  const off = createSession(istanbul, { seed: 11, density: 'light' });
  assert.equal(off.sounder.drill, false);
  assert.equal(assess(off, {}).filter((r) => r.id.startsWith('sounder-')).length, 0);
});
