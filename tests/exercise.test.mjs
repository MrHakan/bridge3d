import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, AREA_GUIDE } from '../js/sim.js';
import { briefing, createRecorder, noteAlerts, lateAlarms, assess, createCoach, spokenAlert, EXERCISE_GUIDE, MODES } from '../js/exercise.js';
import { summariseEncounters } from '../js/colreg/debrief.js';
import { createAlertManager } from '../js/bam.js';
import { freeRow } from '../js/replay.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const strait = load('gibraltar');
const bosphorus = load('istanbul');

test('the briefing names the objective, the criteria as guides, the ship and the conditions', () => {
  const s = createSession(strait, { seed: 3, visibility: 'fog', ais: 'none' });
  const b = briefing(s, { mode: 'assessment', daylight: 'night', route: false });
  assert.equal(b.mode, 'assessment');
  assert.equal(b.objective, strait.scenario.objective);
  assert.ok(b.tasks.some((t) => /Rule 6/.test(t)), 'restricted visibility adds the safe-speed task');
  assert.ok(b.tasks.some((t) => /No AIS/.test(t)), 'radar only replaces the lookout task');
  assert.ok(b.criteria.some((c) => /cross-track error is not judged/.test(c)), 'no route, no XTD criterion');
  assert.match(b.fine, /guides, not STCW, COLREG or IMO numbers/);
  const ship = Object.fromEntries(b.ship);
  assert.match(ship['Draught fwd / aft'], /^\d+\.\d\d \/ \d+\.\d\d m$/);
  assert.equal(Object.fromEntries(b.conditions).Light, 'Night');
  assert.equal(briefing(s, { mode: 'nonsense' }).mode, 'training');
});

test('a session records its run: samples every few seconds, the result as an event, encounters scored', () => {
  const s = createSession(strait, { seed: 7 });
  s.setTelegraph(3);
  while (s.time < 900 && !s.result) s.step();
  const rec = s.record;
  assert.ok(rec.samples.length >= 900 / EXERCISE_GUIDE.sampleS - 2 && rec.samples.length <= 900 / EXERCISE_GUIDE.sampleS + 2, `${rec.samples.length} samples`);
  const a = rec.samples[10], b = rec.samples[11];
  assert.ok(b.t - a.t >= EXERCISE_GUIDE.sampleS - 0.3 && b.t - a.t <= EXERCISE_GUIDE.sampleS + 0.3);
  assert.equal(rec.samples[0].traffic.length % 4, 0, 'traffic as id, e, n, heading');
  assert.ok(rec.ships.size >= 1);
  // at(): the sample at or just before a time.
  assert.equal(rec.at(a.t + 1), a);
  assert.equal(rec.at(-5), rec.samples[0]);
  assert.equal(rec.at(1e9), rec.samples[rec.samples.length - 1]);
  const rows = summariseEncounters(s.encounters);
  assert.ok(rows.length >= 1, 'the Strait of Gibraltar has encounters within 15 minutes');
  assert.ok(rows.every((r) => !r.score || (r.score.total >= 0 && r.score.total <= 100)));
  // Stats carry the time of the closest ship and of the least net UKC, for the replay.
  assert.ok(Number.isFinite(s.stats.closestAt) && s.stats.closestName);
  assert.ok(Number.isFinite(s.stats.minNetAt));
});

test('a collision ends the run with a result event and a card for that ship', () => {
  const s = createSession(bosphorus, { seed: 11 });
  const own = s.own;
  const other = s.traffic.ships[0];
  other.e = own.e; other.n = own.n + own.spec.L * 0.4;
  s.step();
  assert.equal(s.result?.kind, 'collision');
  const ev = s.record.events.at(-1);
  assert.equal(ev.kind, 'result');
  assert.equal(ev.t, s.result.time);
  const rows = summariseEncounters(s.encounters);
  assert.equal(rows[0].outcome, 'collision');
  const crit = Object.fromEntries(assess(s, { encounters: rows }).map((r) => [r.id, r]));
  assert.equal(crit.safe.pass, false);
  assert.equal(crit.safe.at, s.result.time);
  assert.equal(crit.done.pass, false);
});

test('familiarisation: the same ship and waters, nobody else about', () => {
  const s = createSession(strait, { seed: 7, familiarise: true });
  assert.equal(s.familiarise, true);
  assert.equal(s.traffic.ships.length, 0);
  s.setTelegraph(3);
  for (let i = 0; i < 400; i++) s.step();
  assert.equal(s.traffic.ships.length, 0, 'no ship spawns later');
  const real = createSession(strait, { seed: 7 });
  assert.deepEqual([real.own.e, real.own.n, real.keel.mean], [createSession(strait, { seed: 7, familiarise: true }).own.e, createSession(strait, { seed: 7, familiarise: true }).own.n, s.keel.mean]);
});

test('alert events: raised once, acknowledged with the response time, rectified alerts acknowledged too', () => {
  const rec = createRecorder();
  const bam = createAlertManager();
  const cond = (on) => (on ? [{ id: 'cpa-3', level: 'alarm', text: 'Dangerous target X: CPA 0.2 NM' }] : []);
  let clock = 0;
  for (; clock < 10; clock++) noteAlerts(rec, bam.update(cond(true), clock), clock * 4, clock);
  assert.equal(rec.events.filter((e) => e.kind === 'alert').length, 1);
  bam.acknowledge(null, clock);
  noteAlerts(rec, bam.list(clock), clock * 4, clock);
  const ack = rec.events.find((e) => e.kind === 'ack');
  assert.ok(ack && Math.abs(ack.after - 10) < 1e-9, 'response time on the alert clock');
  // Cleared, then back: a new alert event.
  noteAlerts(rec, bam.update(cond(false), 11), 44, 11);
  noteAlerts(rec, bam.update(cond(true), 12), 48, 12);
  assert.equal(rec.events.filter((e) => e.kind === 'alert').length, 2);
  // Rectified before acknowledgement: it stays listed; acknowledging takes it off and counts.
  noteAlerts(rec, bam.update(cond(false), 13), 52, 13);
  assert.equal(bam.list(13)[0].state, 'rectified');
  noteAlerts(rec, bam.list(13), 52, 13);
  assert.equal(lateAlarms(rec, 13 + EXERCISE_GUIDE.ackAlarmS + 1).length, 1, 'still waiting past the guide');
  bam.acknowledge(null, 90);
  noteAlerts(rec, bam.list(90), 60, 90);
  const acks = rec.events.filter((e) => e.kind === 'ack');
  assert.equal(acks.length, 2);
  assert.ok(acks[1].after > EXERCISE_GUIDE.ackAlarmS);
  // Cautions are not recorded as alerts.
  noteAlerts(rec, bam.update([{ id: 'wop-2', level: 'caution', text: 'Wheel over' }], 91), 64, 91);
  assert.equal(rec.events.filter((e) => e.kind === 'alert').length, 2);
});

test('the assessment judges late acknowledgements and the XTD limit, and leaves unjudged ones open', () => {
  const s = createSession(strait, { seed: 5 });
  s.setTelegraph(2);
  for (let i = 0; i < 40; i++) s.step();
  s.record.event(5, 'alert', 'Dangerous target Y', { level: 'alarm', id: 'cpa-9' });
  s.record.event(90, 'ack', 'Acknowledged after 85 s', { level: 'alarm', id: 'cpa-9', after: 85 });
  const xtd = { monitored: true, max: 140, maxAt: 33, breach: { xtd: 140, leg: 1, limit: 110, at: 33 } };
  const rows = Object.fromEntries(assess(s, { xtd }).map((r) => [r.id, r]));
  assert.equal(rows.ack.pass, false);
  assert.equal(rows.ack.at, 90);
  assert.equal(rows.xtd.pass, false);
  assert.equal(rows.xtd.at, 33);
  assert.match(rows.xtd.value, /140 m on leg 2 \(limit 110 m\)/);
  assert.equal(rows.encounters.pass, null);
  const open = Object.fromEntries(assess(s, {}).map((r) => [r.id, r]));
  assert.equal(open.xtd.pass, null, 'no route, not judged');
  assert.equal(open.done.value, 'Not yet');
  assert.equal(open.done.pass, null, 'a run still going has not failed its passage');
});

test('the coach gives each hint once, on its trigger', () => {
  const c = createCoach();
  const base = { time: 5, sensors: { telegraph: 0 }, alerts: [], options: { ais: 'required' }, vis: { restricted: false }, ttCount: 0, ukc: null };
  const first = c.update(base);
  assert.equal(first?.id, 'start');
  assert.match(first.text, /Ring the engine ahead/);
  assert.match(createCoach().update({ ...base, sensors: { telegraph: 3 } }).text, /^Engine orders/);
  assert.equal(c.update(base), null, 'not twice');
  const alarm = { id: 'cpa-4', level: 'alarm', state: 'unack', text: 'Dangerous target' };
  assert.equal(c.update({ ...base, time: 100, alerts: [alarm] })?.id, 'dangerous');
  assert.equal(c.update({ ...base, time: 101, alerts: [alarm] }), null, 'the acknowledge hint waits 20 s');
  assert.equal(c.update({ ...base, time: 125, alerts: [alarm] })?.id, 'ack');
  assert.equal(c.update({ ...base, time: 130, ukc: { net: 1.2, fnh: 0.4 } })?.id, 'squat');
  assert.equal(c.update({ ...base, time: 200, options: { ais: 'none' } })?.id, 'radar-only');
  assert.ok(MODES.training.hints && !MODES.assessment.hints);
});

test('spoken alerts say the priority and the head of the text', () => {
  assert.equal(spokenAlert({ level: 'alarm', text: 'Dangerous target MELTEM: CPA 0.12 NM in 4.0 min' }), 'Alarm. Dangerous target MELTEM.');
  assert.equal(spokenAlert({ level: 'warning', text: 'Off track: XTD 140 m' }), 'Warning. Off track.');
});

test('off the chart: counted, back on resets it, and the run ends after the guide time', () => {
  const s = createSession(strait, { seed: 3, density: 'none' });
  // South of the chart, away from the finish line in the north.
  const e0 = s.own.e, off = () => { s.own.e = e0; s.own.n = -1e6; };
  off();
  for (let i = 0; i < 40; i++) { off(); s.step(); }
  assert.ok(s.offChartS > 0 && !s.result, 'counting, not over yet');
  const s2 = createSession(strait, { seed: 3, density: 'none' });
  s2.step();
  assert.equal(s2.offChartS, 0, 'on the chart: nothing counted');
  while (!s.result && s.time < AREA_GUIDE.offChartS + 60) { off(); s.step(); }
  assert.equal(s.result?.kind, 'left');
  assert.match(s.result.text, /Left the exercise area/);
});

test('after the result the ship and the clock take no orders', () => {
  const s = createSession(strait, { seed: 3, density: 'none' });
  s.step();
  s.result = { kind: 'collision', text: 'test', time: s.time };
  const before = [s.own.telegraph, s.own.helm, s.warpIndex, s.fog.programme];
  s.setTelegraph(4); s.setHelm(20); s.setWarp(3); s.setFogProgramme('way'); s.whistle('P');
  assert.deepEqual([s.own.telegraph, s.own.helm, s.warpIndex, s.fog.programme], before);
  assert.equal(s.fog.blasts.length, 0);
});

test('the debrief at the start of a run does not call charted water off the chart', () => {
  const s = createSession(strait, { seed: 3 });
  const row = assess(s).find((r) => r.id === 'ukc');
  assert.equal(row.value, 'Not sampled yet');
});

test('replay: a ship name keeps clear of a timestamp and the corner boxes already on the picture', () => {
  // A timestamp: left 100, top 85, 30 px wide, 14 tall; the telemetry box 8.5..28.5 high.
  const placed = [{ x: 8.5, y: 8.5, w: 360, h: 20 }, { x: 100, y: 85, w: 30, h: 14 }];
  assert.equal(freeRow(placed, 110, 40, [92, 106, 120]), 106, 'past the stamp');
  assert.equal(freeRow(placed, 110, 40, [80, 98, 112]), 112, 'rows reaching into the stamp are taken');
  assert.equal(freeRow(placed, 140, 40, [92]), 92, 'beside the stamp is free');
  // Under the telemetry box: a label centred at 32 reaches up to 25, inside the box (to 28.5).
  assert.equal(freeRow(placed, 50, 40, [32]), undefined);
  assert.equal(freeRow(placed, 50, 40, [36]), 36);
});
