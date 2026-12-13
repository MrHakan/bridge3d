// Review fixes on M6/M7: trial manoeuvre, the trainee's orders, heading control, alarm
// outcomes, the recorder's caps, the route check and the briefing's criteria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { createRecorder, noteAlerts, noteAck, lateAlarms, pendingAlarms, assess, briefing, CRITERIA, EXERCISE_GUIDE } from '../js/exercise.js';
import { trialApproach, isDangerous, NM, TARGET_GUIDE } from '../js/targets.js';
import { createSteering, STEERING_GUIDE } from '../js/steering.js';
import { createAlertManager } from '../js/bam.js';
import { buildRoute, checkRoute } from '../js/route.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const fictional = load('fictional');

test('a delayed trial is dangerous for a close pass inside the window, though a closer one comes later', () => {
  const window = TARGET_GUIDE.tcpaMin * 60;
  const vs = 5;                                     // target heading south, m/s
  const d1 = 0.5 * TARGET_GUIDE.cpaNm * NM;         // the pass before the manoeuvre
  const t1 = 0.5 * window;
  const own = { e: 0, n: 0, ve: 0, vn: 0 };
  const tgt = { e: d1, n: vs * t1, ve: 0, vn: -vs };
  const td = t1 + 60;
  // After the delay, a trial that meets the target exactly, long after the guide's window.
  const T2 = 2 * window;
  const pe = d1, pn = -vs * (td - t1);
  const ue = pe / T2, un = -vs + pn / T2;
  const trial = { course: (Math.atan2(ue, un) * 180 / Math.PI + 360) % 360, speed: Math.hypot(ue, un), delay: td };
  const a = trialApproach(own, trial, tgt);
  assert.ok(a.cpa < 1, `the closest pass of all is the late one (${a.cpa.toFixed(1)} m)`);
  assert.ok(a.tcpa > window);
  assert.ok(Math.abs(a.window.cpa - d1) < 1 && Math.abs(a.window.tcpa - t1) < 1, JSON.stringify(a.window));
  assert.equal(isDangerous(a), true, 'the pass inside the window is dangerous');
});

test('on equal distances the earlier time stands: a delay alone does not move the answer', () => {
  const own = { e: 0, n: 0, ve: 0, vn: 0 };
  const tgt = { e: 300, n: 0, ve: 0, vn: 0 };
  const now = trialApproach(own, { course: 0, speed: 0, delay: 0 }, tgt);
  const later = trialApproach(own, { course: 0, speed: 0, delay: 120 }, tgt);
  assert.equal(now.tcpa, 0);
  assert.equal(later.tcpa, 0);
  assert.equal(isDangerous(now), isDangerous(later));
});

test('orders are noted as given: before the first step, across a mode change, in their order', () => {
  const s = createSession(fictional, { seed: 4 });
  const t0 = s.own.telegraph;
  s.steering.setMode('auto');
  s.steering.turnBy(20);
  s.setTelegraph(0);
  s.step();
  let o = s.encounters.orders;
  assert.deepEqual(o.map((x) => [x.kind, x.value]), [['helm', 20], ['engine', 0]]);
  assert.equal(o[1].from, t0);
  // Between steps: autopilot +20, then hand -20, then the telegraph: all three, in that order.
  s.steering.turnBy(20);
  s.setHelm(-20);
  s.setTelegraph(1);
  s.step();
  o = s.encounters.orders.slice(2);
  assert.deepEqual(o.map((x) => [x.kind, x.value]), [['helm', 20], ['helm', -20], ['engine', 1]]);
});

test('an NFU hold is credited as the rudder it moved, and a tap that moves nothing is no order', () => {
  const s = createSession(fictional, { seed: 2 });
  s.step();
  s.steering.setMode('nfu');
  s.steering.tiller = 1;
  s.step();                                   // the rudder barely moving yet
  s.steering.tiller = 0;
  const n = s.encounters.orders.length;
  s.step();
  const tap = s.encounters.orders.slice(n);
  assert.ok(tap.every((x) => x.value !== 0), 'no midships phantom');
  s.setHelm(-20);
  s.step();
  const last = s.encounters.orders.at(-1);
  assert.deepEqual([last.kind, last.value], ['helm', -20]);
  assert.equal(last.index, s.encounters.orders.length - 1);
});

test('an NFU tiller put the other way while held is a new order', () => {
  const s = createSession(fictional, { seed: 2 });
  s.step();
  s.steering.setMode('nfu');
  s.steering.tiller = 1;
  for (let i = 0; i < 24; i++) s.step();
  s.steering.tiller = -1;
  for (let i = 0; i < 80; i++) s.step();
  s.steering.tiller = 0;
  s.step();
  const helm = s.encounters.orders.filter((o) => o.kind === 'helm');
  assert.equal(helm.length, 2);
  assert.ok(helm[0].value > 0, 'the first order stays to starboard');
  assert.ok(helm[1].value < 0, 'the second goes to port');
});

test('a leg opening now does not hide a dangerous pass on the trial leg', () => {
  // 100 m now and opening on the present motion; after a 60 s delay the trial brings her back
  // to 120 m: the closest of all is now, the dangerous pass the later one.
  const own = { e: 0, n: 0, ve: 0, vn: 0 };
  const tgt = { e: 100, n: 0, ve: 2, vn: 2 };
  const trial = { course: Math.atan2(4, 2) * 180 / Math.PI, speed: Math.hypot(4, 2), delay: 60 };
  const a = trialApproach(own, trial, tgt);
  assert.ok(Math.abs(a.cpa - 100) < 1e-6 && a.tcpa === 0, 'the closest of all is now');
  assert.ok(Math.abs(a.window.cpa - 120) < 1e-6 && Math.abs(a.window.tcpa - 170) < 1e-6);
  assert.ok(a.window.tcpa > 60 && a.window.cpa < TARGET_GUIDE.cpaNm * NM, JSON.stringify(a.window));
  assert.equal(isDangerous(a), true);
});

test('a wheel turned to one side is one order, to where it stopped', () => {
  const s = createSession(fictional, { seed: 4 });
  s.step();
  for (let h = 1; h <= 20; h++) { s.setHelm(h); s.step(); }      // a sweep, a degree a step
  s.setHelm(-10); s.step();                                        // over to the other side
  for (let i = 0; i < 8; i++) s.step();
  s.setHelm(-15); s.step();                                        // a new order, later
  const helm = s.encounters.orders.filter((o) => o.kind === 'helm');
  assert.deepEqual(helm.map((o) => o.value), [20, -10, -15]);
  assert.equal(helm[0].from, 0);
  assert.equal(helm[0].label, 'Starboard 20°');
});

test('a wheel turned at a time warp is still one order: the settle time is the trainee\'s', () => {
  const sweep = (warpIndex) => {
    const s = createSession(fictional, { seed: 4 });
    s.setWarp(warpIndex);
    s.step();
    // A degree every 2 s of simulated time: an eighth of a second each at ×16.
    for (let h = 1; h <= 20; h++) { s.setHelm(h); for (let i = 0; i < 8; i++) s.step(); }
    return s.encounters.orders.filter((o) => o.kind === 'helm').length;
  };
  assert.equal(sweep(4), 1, '×16: one order');
  assert.equal(sweep(0), 20, '×1: a degree every 2 s is twenty orders');
});

test('orders given in the step a steering mode changes are kept', () => {
  const s = createSession(fictional, { seed: 4 });
  s.step();
  s.steering.setMode('auto');
  s.steering.turnBy(20);
  s.step();
  s.setHelm(-20);
  s.step();
  const helm = s.encounters.orders.filter((o) => o.kind === 'helm');
  assert.deepEqual(helm.map((o) => o.value), [20, -20]);
  // An NFU hold counts from when the tiller is put over, before it is let go.
  s.steering.setMode('nfu');
  s.steering.tiller = -1;
  for (let i = 0; i < 8; i++) s.step();
  const held = s.encounters.orders.at(-1);
  assert.match(held.label, /^NFU, rudder \d+° port$/);
  assert.ok(held.value < 0);
  s.setTelegraph(s.own.telegraph + 1);
  s.step();
  const times = s.encounters.orders.map((o) => o.time);
  assert.deepEqual(times, [...times].sort((x, y) => x - y), 'in the order given');
});

test("NFU and autopilot orders are recorded as the trainee's; the autopilot's rudder is not", () => {
  const s = createSession(fictional, { seed: 4 });
  s.setTelegraph(3);
  for (let i = 0; i < 5; i++) s.step();
  const orders = () => s.encounters.orders.filter((o) => o.kind === 'helm');
  // NFU: the tiller held to starboard, then let go.
  s.steering.setMode('nfu');
  s.step();
  const put = s.time;
  s.steering.tiller = 1;
  for (let i = 0; i < 6; i++) s.step();
  s.steering.tiller = 0;
  s.step();
  const nfu = orders().at(-1);
  assert.ok(nfu, 'an NFU order is recorded');
  assert.ok(nfu.value > 0, `to starboard (${nfu.value})`);
  assert.ok(Math.abs(nfu.time - put) < 2, 'timed from when the tiller was put over');
  assert.match(nfu.label, /^NFU, rudder \d+° starboard$/);
  // Autopilot: its own rudder orders are not the trainee's; a new set heading is.
  s.steering.setMode('auto');
  const before = orders().length;
  for (let i = 0; i < 40; i++) s.step();
  assert.equal(orders().length, before, 'no order from the autopilot steering');
  s.steering.turnBy(20);
  s.step();
  const auto = orders().at(-1);
  assert.equal(orders().length, before + 1);
  assert.equal(auto.value, 20);
  assert.match(auto.label, /^Autopilot to \d{3}° \(20° to starboard\)$/);
  // Back to hand: taking over is not an order; the next helm order is.
  s.steering.setMode('hand');
  for (let i = 0; i < 3; i++) s.step();
  assert.equal(orders().length, before + 1);
  s.setHelm(-10);
  s.step();
  assert.equal(orders().at(-1).value, -10);
});

test('off heading: holding a heading any time beyond the limit counts; a commanded turn does not', () => {
  const own = { heading: 0, rot: 0, rudder: 0, helm: 0, spec: { L: 120 }, handling: { rotMax: 0.5 } };
  const st = createSteering(own);
  st.setMode('auto');
  // Holding 000°, she is 20° off and swinging back: still off heading after the guide's time.
  own.heading = 20; own.rot = -0.2;
  for (let i = 0; i < STEERING_GUIDE.offHeadingS + 2; i++) st.step(1);
  assert.equal(st.offHeading, true, 'turning back is not being on heading');
  // A commanded turn: not off heading while she turns towards it…
  st.turnBy(40);
  own.rot = 0.2;
  for (let i = 0; i < STEERING_GUIDE.offHeadingS + 5; i++) st.step(1);
  assert.equal(st.offHeading, false, 'turning towards a new set heading');
  // …but off heading once she stops turning towards it.
  own.rot = 0;
  for (let i = 0; i < STEERING_GUIDE.offHeadingS + 1; i++) st.step(1);
  assert.equal(st.offHeading, true);
  // Within the limit the turn is over: from then on she holds the heading.
  own.heading = 38;
  st.step(1);
  assert.equal(st.turning, false);
  assert.ok(STEERING_GUIDE.escalateS > 0);
});

test('the recorder counts every event and keeps alarm outcomes past the list cap', () => {
  const s = createSession(fictional, { seed: 2 });
  const rec = s.record;
  rec.event(1, 'alert', 'Dangerous target A', { level: 'alarm', id: 'cpa-1' });
  for (let i = 0; i < EXERCISE_GUIDE.maxEvents + 100; i++) rec.event(2 + i, 'note', `n${i}`);
  assert.equal(rec.events.length, EXERCISE_GUIDE.maxEvents);
  assert.equal(rec.total, EXERCISE_GUIDE.maxEvents + 101);
  const n = EXERCISE_GUIDE.maxEvents + 100;
  assert.deepEqual(rec.since(rec.total - 3).map((e) => e.text), [`n${n - 3}`, `n${n - 2}`, `n${n - 1}`]);
  assert.equal(rec.since(rec.total).length, 0);
  const row = assess(s, {}).find((r) => r.id === 'ack');
  assert.match(row.value, /^0 of 1 acknowledged/, 'the alarm still counts after it left the list');
});

test('alarms: pending inside the guide, late after it, failure timed at the late alarm', () => {
  const s = createSession(fictional, { seed: 2 });
  const bam = createAlertManager();
  const a = (id) => [{ id, level: 'alarm', text: `Dangerous target ${id}` }];
  noteAlerts(s.record, bam.update(a('cpa-1'), 0), 10, 0);
  bam.acknowledge('cpa-1', 5);
  noteAlerts(s.record, bam.list(5), 15, 5);
  noteAlerts(s.record, bam.update([...a('cpa-1'), ...a('cpa-2')], 20), 30, 20);
  const g = EXERCISE_GUIDE.ackAlarmS;
  const at = (clock) => assess(s, { lateAlarms: lateAlarms(s.record, clock), pendingAlarms: pendingAlarms(s.record, clock) }).find((r) => r.id === 'ack');
  const early = at(20 + g - 1);
  assert.equal(early.pass, null, 'one met, one still within the guide: not judged yet');
  assert.match(early.value, /1 still within/);
  const late = at(20 + g + 1);
  assert.equal(late.pass, false);
  assert.equal(late.at, 30, 'jumps to the late alarm, not the first one');
});

test('an acknowledgement is recorded as it is given, though the alert clears before the next look', () => {
  const rec = createRecorder();
  const bam = createAlertManager();
  const cond = [{ id: 'antigrounding', level: 'alarm', text: 'Anti-grounding' }];
  noteAlerts(rec, bam.update(cond, 0), 0, 0);
  const [alert] = bam.list(3);
  bam.acknowledge(alert.id, 3);
  noteAck(rec, alert, 12, 3);
  noteAlerts(rec, bam.update([], 4), 16, 4);   // cleared: BAM drops it
  const acks = rec.events.filter((e) => e.kind === 'ack');
  assert.equal(acks.length, 1);
  assert.equal(acks[0].after, 3);
  assert.equal(acks[0].t, 12);
});

test('a warning escalated to an alarm is recorded as an alarm and timed from the escalation', () => {
  const rec = createRecorder();
  const bam = createAlertManager();
  noteAlerts(rec, bam.update([{ id: 'off-heading', level: 'warning', text: 'Off heading' }], 0), 0, 0);
  noteAlerts(rec, bam.update([{ id: 'off-heading', level: 'alarm', text: 'Off heading' }], 30), 40, 30);
  assert.equal(rec.alarms.filter((e) => e.kind === 'alert').length, 1);
  assert.equal(lateAlarms(rec, 30 + EXERCISE_GUIDE.ackAlarmS - 1).length, 0);
  assert.equal(lateAlarms(rec, 30 + EXERCISE_GUIDE.ackAlarmS + 1).length, 1);
});

test('an unacknowledged alarm that clears and comes back is the same alarm, on its first clock', () => {
  const rec = createRecorder();
  const bam = createAlertManager();
  const off = (level) => [{ id: 'off-heading', level, text: 'Off heading' }];
  noteAlerts(rec, bam.update(off('warning'), 0), 0, 0);
  noteAlerts(rec, bam.update(off('alarm'), 30), 30, 30);
  noteAlerts(rec, bam.update([], 31), 31, 31);                 // rectified, not acknowledged
  const r = 31 + EXERCISE_GUIDE.ackAlarmS;                      // the condition returns, past the guide
  const back = bam.update(off('alarm'), r);
  assert.equal(back[0].unackSince, r);
  noteAlerts(rec, back, r, r);
  assert.equal(rec.alarms.filter((e) => e.kind === 'alert' && e.level === 'alarm').length, 1, 'one alarm');
  assert.equal(lateAlarms(rec, r).length, 1, 'late from its first escalation');
  // A warning that eases while waiting keeps the level it reached.
  noteAlerts(rec, bam.update(off('warning'), r + 1), r + 1, r + 1);
  assert.equal(lateAlarms(rec, r + 1).length, 1);
});

test('an alarm that eases to a caution unacknowledged keeps its outcome; an acknowledged warning that escalates waits from then', () => {
  const rec = createRecorder();
  const bam = createAlertManager();
  const g = EXERCISE_GUIDE.ackAlarmS;
  noteAlerts(rec, bam.update([{ id: 'ukc', level: 'alarm', text: 'UKC' }], 0), 0, 0);
  noteAlerts(rec, bam.update([{ id: 'ukc', level: 'caution', text: 'UKC' }], g + 5), g + 5, g + 5);
  noteAlerts(rec, bam.update([], g + 6), g + 6, g + 6);
  assert.equal(lateAlarms(rec, g + 6).length, 1, 'late: it waited past the guide');
  // Eased inside the guide: neither late nor pending.
  const r2 = createRecorder(), b2 = createAlertManager();
  noteAlerts(r2, b2.update([{ id: 'ukc', level: 'alarm', text: 'UKC' }], 0), 0, 0);
  noteAlerts(r2, b2.update([{ id: 'ukc', level: 'caution', text: 'UKC' }], 5), 5, 5);
  assert.equal(lateAlarms(r2, 500).length, 0);
  assert.equal(pendingAlarms(r2, 500).length, 0);
  assert.equal(r2.eased, 1);
  // A warning acknowledged at once, escalated much later: timed from the escalation.
  const r3 = createRecorder(), b3 = createAlertManager();
  noteAlerts(r3, b3.update([{ id: 'x', level: 'warning', text: 'X' }], 0), 0, 0);
  b3.acknowledge('x', 1);
  noteAlerts(r3, b3.update([{ id: 'x', level: 'warning', text: 'X' }], 1), 1, 1);
  const up = b3.update([{ id: 'x', level: 'alarm', text: 'X' }], 200);
  noteAlerts(r3, up, 200, 200);
  assert.equal(lateAlarms(r3, 205).length, 0, 'not late five seconds after escalating');
  assert.equal(pendingAlarms(r3, 205).length, 1);
});

test('the briefing lists the criteria the debrief judges, with the encounter pass mark', () => {
  const s = createSession(fictional, { seed: 3 });
  const b = briefing(s, { mode: 'assessment', route: true });
  // In clear visibility every criterion but the fog signals' (js/fog.js); and the fishing fleet's only
  // where the area has one (js/fleet-rules.js).
  const briefed = CRITERIA.filter((c) => c.id !== 'fog' && c.id !== 'fleet');
  assert.equal(b.criteria.length, briefed.length);
  assert.ok(b.criteria.some((c) => c.includes(`at least ${EXERCISE_GUIDE.encounterPass} of 100`)));
  const rows = assess(s, { encounters: [] });
  for (const c of briefed) assert.ok(rows.some((r) => r.id === c.id), `${c.id} is judged`);
  assert.ok(!rows.some((r) => r.id === 'fog'), 'no fog, no fog signals judged');
  // In fog they are briefed, and judged once she has been in it.
  const f = createSession(fictional, { seed: 3, visibility: 'fog' });
  assert.equal(briefing(f, { route: true }).criteria.length, CRITERIA.length - 1, 'every criterion but the fleet\'s');
  f.step();
  assert.ok(assess(f, { encounters: [] }).some((r) => r.id === 'fog'));
  assert.equal(rows.find((r) => r.id === 'closest').pass, null, 'the closest ship is for information');
});

test('the route check samples the track itself and reports water off the chart as unknown', () => {
  const route = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000 }], { name: 'Test' });
  // A narrow shoal strip exactly on the track.
  const strip = { depthAt: (e) => (Math.abs(e) < 2 ? 1 : 50), chart: {} };
  assert.ok(checkRoute(route, strip, { safetyContour: 10 }).some((f) => f.kind === 'safety'), 'the centreline is checked');
  // Deep water, but part of the corridor is off the chart.
  const edge = { depthAt: () => 50, covers: (e) => e < 80, chart: {} };
  const found = checkRoute(route, edge, { safetyContour: 10 });
  assert.deepEqual(found.map((f) => f.kind), ['uncharted']);
});
