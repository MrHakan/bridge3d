import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SIGNAL_MEANINGS, SIGNALS_GUIDE, MANOEUVRING_LIGHT, signalOf, lit, straitBends, createSignalLog, signalRows, signalsTask
} from '../js/signals.js';
import { createFogLog } from '../js/fog.js';
import { entity, mulberry32, KN, NM } from '../js/colreg/sim-core.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const recorder = () => { const events = []; return { events, event: (t, kind, text, extra = {}) => events.push({ t, kind, text, ...extra }) }; };

/** Her and one traffic ship on the open sea, the clock and the logs: what the signal log reads. */
function scene({ rel = 45, range = 0.6 * NM, heading = 270, kn = 12, L = 180, drill = false } = {}) {
  const rng = mulberry32(3);
  const own = entity('container', rng, { L: 200, status: 'underway', mode: 'route', speedKn: 12, heading: 0, e: 0, n: 0 });
  own.id = 0; own.telegraph = 4;
  const b = rel * Math.PI / 180;
  const t = entity('bulk', rng, { L, status: 'underway', mode: 'route', speedKn: kn, heading, e: Math.sin(b) * range, n: Math.cos(b) * range, route: null });
  t.id = 7;
  const record = recorder();
  const fog = createFogLog({ seed: 1, record });
  const log = createSignalLog({ drill, record });
  const ctx = { time: 0, own, ships: [t], visM: 10 * NM, fog, narrow: false, axis: null, isLand: () => false, traffic: null };
  const step = (s, fn) => {
    for (let i = 0; i < s * 4; i++) {
      ctx.time += 0.25;
      fn?.(ctx.time);
      fog.step(0.25, { time: ctx.time, own, ships: ctx.ships, restricted: false, visM: ctx.visM, riskCpa: 926 });
      log.step(0.25, ctx);
    }
  };
  return { own, t, fog, log, ctx, step, record };
}

test('Rule 34 patterns and their meanings, from the rules', () => {
  const by = Object.fromEntries(SIGNAL_MEANINGS.map((m) => [m.pattern, m]));
  // Rule 32: P a prolonged blast (4 to 6 s), S a short one (about 1 s).
  assert.match(by.S.means, /altering my course to starboard/); assert.equal(by.S.rule, 'Rule 34(a)');
  assert.match(by.SS.means, /altering my course to port/);
  assert.match(by.SSS.means, /operating astern propulsion/);
  assert.match(by.PPS.means, /overtake you on your starboard side/); assert.equal(by.PPS.rule, 'Rule 34(c)(i)');
  assert.match(by.PPSS.means, /overtake you on your port side/);
  assert.match(by.PSPS.means, /agreement to be overtaken/); assert.equal(by.PSPS.rule, 'Rule 34(c)(ii)');
  assert.equal(by.SSSSS.rule, 'Rule 34(d)');
  assert.equal(by.P.rule, 'Rule 34(e)');
  // At least five short and rapid blasts: six are the doubt signal too; four are none.
  assert.equal(signalOf('SSSSSS').id, 'doubt');
  assert.equal(signalOf('SSSS'), null);
  assert.equal(new Set(SIGNAL_MEANINGS.map((m) => m.pattern)).size, SIGNAL_MEANINGS.length);
  // Rule 34(b)(ii): flashes of about 1 s, 1 s apart, signals at least 10 s apart; (iii) 5 miles; Annex I 12: 2 m above.
  assert.deepEqual([MANOEUVRING_LIGHT.flashS, MANOEUVRING_LIGHT.gapS, MANOEUVRING_LIGHT.repeatS, MANOEUVRING_LIGHT.rangeNm, MANOEUVRING_LIGHT.aboveMastheadM], [1, 1, 10, 5, 2]);
  // Two flashes (altering to port): on, off, on, then dark for 10 s, and again.
  const f = { start: 100, until: 140, count: 2, rapid: false };
  const at = (dt) => lit(f, 100 + dt);
  assert.deepEqual([0.5, 1.5, 2.5, 3.5, 8, 12.5, 13.5, 14.5, 15.5].map(at), [true, false, true, false, false, false, true, false, true]);
  assert.equal(lit(f, 99), false);
  assert.ok(Object.isFrozen(SIGNALS_GUIDE));
});

test('a traffic vessel giving way in sight sounds and flashes Rule 34(a); following her route she does not', () => {
  const { t, log, step, fog, record } = scene({ rel: 45, range: 0.6 * NM, heading: 270 });
  step(5);
  // She turns to starboard for own ship (giving way, Rule 15/16): one short blast, the light flashing once.
  t.avoid = { until: 1e9 };
  step(10, () => { t.heading = (t.heading + 1.5) % 360; });
  const h = log.heard.at(-1);
  assert.ok(h, 'heard');
  assert.equal(h.pattern, 'S');
  assert.equal(h.meaning, 'starboard');
  assert.ok(h.rel > 0 && h.rel < 90, `on her starboard bow: ${h.rel}`);
  assert.ok(fog.heard.some((x) => x.pattern === 'S' && x.whistle?.startsWith('Rule 34(a)')), 'on the sound reception and the heard list');
  assert.ok(record.events.some((e) => /Whistle heard from .*: one short blast \(Rule 34\(a\)/.test(e.text)));
  // A ship of 180 m carries the manoeuvring light: lit for the flash.
  const ids = [];
  assert.equal(log.flashing(h.t + 0.5, ids), 1);
  assert.equal(log.lightOn(t.id, h.t + 0.5), true);
  // Steady again, then round to port, still giving way: two short blasts.
  step(10);
  step(10, () => { t.heading = (t.heading + 358.5) % 360; });
  assert.equal(log.heard.at(-1).pattern, 'SS');
  // Following her route (no manoeuvre under the rules): no signal.
  const quiet = scene({ rel: 45, range: 0.6 * NM, heading: 270 });
  quiet.step(5);
  quiet.step(10, () => { quiet.t.heading = (quiet.t.heading + 1.5) % 360; });
  assert.equal(quiet.log.heard.length, 0);
  // Beyond the guide's range she does not sound to own ship.
  const far = scene({ rel: 45, range: 1.5 * NM });
  far.step(5);
  far.t.avoid = { until: 1e9 };
  far.step(10, () => { far.t.heading = (far.t.heading + 1.5) % 360; });
  assert.equal(far.log.heard.length, 0);
});

test('stopping for her, and doubting her: three short blasts, and five', () => {
  // Own ship the give-way vessel (the other on her starboard bow, crossing), holding on: the other doubts her.
  const x = scene({ rel: 40, range: 0.55 * NM, heading: 270, kn: 10 });
  // On collision course: put the other where she meets own ship in a while.
  const tc = 100;
  x.t.e = 10 * KN * tc; x.t.n = 12 * KN * tc;
  x.step(60);
  const p = x.log.heard.map((h) => h.pattern);
  assert.ok(p.includes('SSSSS'), `doubt heard: ${p}`);
  // Stopping for another, from way on: the exercise's model of going astern.
  const y = scene({ rel: 60, range: 0.5 * NM });
  y.step(3);
  y.t.avoid = { until: 1e9, slow: 0.05 };
  y.step(2);
  assert.equal(y.log.heard.at(-1).pattern, 'SSS');
});

test('her own signals in the debrief: Rule 34(a) given or not, an overtaking request answered, a doubt', () => {
  // Altering 30° to starboard with a vessel in sight 1 nm off: one short blast wanted.
  const a = scene({ rel: 300, range: 1 * NM, heading: 90, kn: 0 });
  a.t.speed = 0;
  a.step(5);
  a.fog.whistle('S', a.ctx.time);
  a.step(4, () => { a.own.heading += 2; });
  a.step(10, () => { a.own.heading = Math.min(30, a.own.heading + 2); });
  a.step(70);
  let row = signalRows(a.log, { over: true }).find((r) => r.id === 'signals-34a');
  assert.equal(row.pass, true, row.value);
  // Back to port with no signal: wrong.
  a.step(10, () => { a.own.heading = Math.max(0, a.own.heading - 2); });
  a.step(70);
  row = signalRows(a.log, { over: true }).find((r) => r.id === 'signals-34a');
  assert.equal(row.pass, false);
  assert.match(row.value, /1 of 2 given; none for two short blasts with/);
  // Alone at sea: no case, no row.
  const b = scene({ rel: 300, range: 5 * NM, heading: 90, kn: 0 });
  b.step(5);
  b.step(15, () => { b.own.heading = Math.min(30, b.own.heading + 2); });
  b.step(70);
  assert.deepEqual(signalRows(b.log, { over: true }), []);
  // An overtaking request in a narrow channel answered with agreement (P S P S).
  const c = scene({ rel: 185, range: 0.4 * NM, heading: 0, kn: 16 });
  c.ctx.narrow = true;
  c.t.e = -60;
  c.step(3);
  const req = c.log.heard.at(-1);
  assert.equal(req?.pattern, 'PPSS', 'overtaking on her port side');
  for (const k of 'PSPS') c.fog.whistle(k, c.ctx.time);
  c.step(25);
  row = signalRows(c.log, { over: true }).find((r) => r.id === 'signals-overtake');
  assert.equal(row.pass, true, row.value);
  assert.match(row.value, /agreed/);
  // Left unanswered: wrong once the time is out.
  const d = scene({ rel: 185, range: 0.4 * NM, heading: 0, kn: 16 });
  d.ctx.narrow = true; d.t.e = -60;
  d.step(3 + SIGNALS_GUIDE.answerS + 2);
  row = signalRows(d.log, { over: true }).find((r) => r.id === 'signals-overtake');
  assert.equal(row.pass, false);
  // A crossing vessel on her port bow that should give way and holds on: the doubt signal wanted.
  const e = scene({ rel: 315, range: 0.6 * NM, heading: 90, kn: 12 });
  const tc = 0.6 * NM / (12 * KN * Math.SQRT2);
  e.t.e = -12 * KN * tc; e.t.n = 12 * KN * tc;
  e.step(SIGNALS_GUIDE.doubtWaitS + 2);
  assert.equal(e.log.doubts.length, 1);
  for (let i = 0; i < 5; i++) e.fog.whistle('S', e.ctx.time);
  e.step(15);
  row = signalRows(e.log, { over: true }).find((r) => r.id === 'signals-doubt');
  assert.equal(row.pass, true, row.value);
});

test('the strait\'s bends from the chart: the Bosphorus has them, the open sea none', () => {
  const ist = load('istanbul');
  const bends = straitBends(ist.scenario);
  assert.ok(bends.length >= 3, `${bends.length} bends`);
  for (const b of bends) assert.ok(Math.abs(b.turn) >= SIGNALS_GUIDE.bend.turnDeg);
  // One of them where the strait's axis turns hard, about 12 to 13 km up it from its southern end.
  assert.ok(bends.some((b) => b.d > 11000 && b.d < 14000), bends.map((b) => b.d).join(', '));
  assert.deepEqual(straitBends(load('dover').scenario), []);
});

test('the signals drill in the Bosphorus: the overtaking request, the bend, a crossing vessel, a doubt; her answers in the debrief', () => {
  const area = load('istanbul');
  const s = createSession(area, { seed: 7, signals: 'drill', daylight: 'night' });
  assert.equal(s.signals.drill, true);
  assert.match(signalsTask(s.signals), /what each whistle signal/);
  // The brief reminds nothing she must give herself.
  const brief = JSON.stringify(briefing(s));
  assert.match(brief, /Signals in the strait/);
  assert.doesNotMatch(brief, /prolonged blast|short blast|agreement/);
  // She keeps to her starboard side of the strait, on the autopilot; answers each signal as it comes.
  s.steering.setMode('auto');
  const stages = new Set();
  let agreed = false;
  while (s.time < 700 && !s.result) {
    if (Math.round(s.time * 4) % 8 === 0) {
      const q = s.scenario.axis.locate(s.own.e, s.own.n);
      s.steering.setHeading = ((q.heading + Math.max(-25, Math.min(25, (q.half * 0.45 - q.lateral) * 0.08))) % 360 + 360) % 360;
    }
    s.step();
    stages.add(s.signals.stage);
    for (const h of s.signals.open()) {
      if (h.pattern === 'PPSS' && !agreed) { agreed = true; s.whistleSignal('PSPS'); }
      s.signals.answer(h.k, signalOf(h.pattern)?.id ?? 'doubt');
    }
  }
  assert.equal(s.result, null, s.result?.text);
  for (const k of ['overtake', 'bend', 'crossing', 'doubt']) assert.ok(stages.has(k), `${k}: ${[...stages]}`);
  const heard = s.signals.heard;
  const ds = s.signals.drillShips;
  // The overtaker asks on her port side, the ship beyond the bend sounds its prolonged blast, the ferry crossing
  // from her port bow alters to starboard and says so.
  assert.ok(heard.some((h) => h.id === ds.overtake.id && h.pattern === 'PPSS'));
  assert.ok(heard.some((h) => h.id === ds.bend.id && h.pattern === 'P'));
  assert.ok(heard.some((h) => h.id === ds.crossing.id && h.pattern === 'S'));
  assert.ok(s.signals.requests[0].answer === 'agree');
  // Her answers, in the debrief.
  const rows = assess(s).rows ?? assess(s);
  const r = rows.find((x) => x.id === 'signals-heard');
  assert.equal(r.pass, true, r.value);
  assert.ok(rows.some((x) => x.id === 'signals-overtake' && x.pass === true));
  // A bend passed with no prolonged blast from her.
  assert.ok(rows.some((x) => x.id === 'signals-bend' && x.pass === false));
  // In the drill the log keeps a signal's pattern and side, not its meaning (her answer gives that).
  assert.ok(s.record.events.some((e) => /Whistle heard from .*what it means: the Signals panel asks/.test(e.text)));
  // One drill a run, solo, in a strait.
  assert.equal(createSession(area, { seed: 7, signals: 'drill', identify: 'on' }).signals.drill, false);
  assert.equal(createSession(area, { seed: 7, signals: 'drill', familiarise: true }).signals.drill, false);
  assert.equal(createSession(load('dover'), { seed: 7, signals: 'drill' }).signals.drill, false);
  assert.equal(createSession(area, { seed: 7, identify: 'on', signals: 'drill' }).identify.on, true);
});
