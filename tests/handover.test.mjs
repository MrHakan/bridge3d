import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { createHandover, handoverRows, HANDOVER_GUIDE } from '../js/handover.js';
import { NM, KN } from '../js/colreg/sim-core.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
/** A handover whose `rng` gives `pick` first (what does not agree), then the course's offset. */
const seq = (...v) => () => v.shift() ?? 0.5;

test('watch handover: what does not agree, one in four nothing', () => {
  assert.equal(createHandover({ drill: true, rng: seq(0.1) }).wrong, null);
  assert.equal(createHandover({ drill: true, rng: seq(0.3) }).wrong, 'course');
  assert.equal(createHandover({ drill: true, rng: seq(0.6) }).wrong, 'engine');
  assert.equal(createHandover({ drill: true, rng: seq(0.9) }).wrong, 'mode');
  assert.equal(createHandover({ rng: seq(0.9) }).wrong, null);
  const c = createHandover({ drill: true, rng: seq(0.3, 0, 0.9) });
  assert.equal(c.off, HANDOVER_GUIDE.offMin);
  assert.deepEqual(createHandover({ drill: true }).checks.includes('eyes'), false);
  assert.deepEqual(createHandover({ drill: true, night: true }).checks.includes('eyes'), true);
});

test('watch handover: her start as handed over, the course or the engine order off', () => {
  const st = { e: 0, n: 0, heading: 41.6, telegraph: 3 };
  const course = createHandover({ drill: true, rng: seq(0.3, 1, 0.1) });
  assert.deepEqual(course.start(st), { e: 0, n: 0, heading: 42 - HANDOVER_GUIDE.offMax, telegraph: 3 });
  assert.deepEqual(course.stated, { course: 42, telegraph: 3, mode: 'auto' });
  const engine = createHandover({ drill: true, rng: seq(0.6) });
  assert.equal(engine.start(st).telegraph, 2);
  assert.equal(engine.start({ ...st, telegraph: 0 }).telegraph, 2, 'a stopped start is handed over at half ahead');
  assert.equal(engine.stated.telegraph, 3);
  assert.equal(createHandover().start(st), st);
});

test('watch handover: the session starts as handed over, and the debrief follows the takeover', () => {
  // Seeds until each of the four turns up.
  const by = {};
  for (let seed = 1; Object.keys(by).length < 4 && seed < 60; seed++) {
    const s = createSession(istanbul, { seed, handover: 'on', density: 'light' });
    by[s.handover.wrong ?? 'none'] ??= s;
  }
  assert.deepEqual(Object.keys(by).sort(), ['course', 'engine', 'mode', 'none']);
  for (const [k, s] of Object.entries(by)) {
    const h = s.handover;
    assert.equal(h.said.length, 6);
    assert.match(h.said[1].text, new RegExp(`^Course ${String(h.stated.course).padStart(3, '0')}° by gyro on the autopilot`));
    assert.equal(s.steering.mode, k === 'mode' ? 'hand' : 'auto', k);
    assert.equal(s.own.telegraph === h.stated.telegraph, k !== 'engine', k);
    assert.equal(Math.abs(Math.round(s.own.heading) - h.stated.course) > 2, k === 'course', k);
    assert.equal(s.encounters.orders.length, 0, 'nothing of the start is the trainee\'s');
  }
  // The course: queried, all checks done, taken over, the autopilot put back.
  const s = by.course, h = s.handover;
  assert.match(h.query(5, 'engine'), /agrees/);
  assert.match(h.query(8, 'course'), /You are right: the autopilot is on \d{3}°, not \d{3}°/);
  for (const k of h.checks.slice(0, -1)) h.check(10, k);
  for (let i = 0; i < 12 * 20; i++) s.step();
  assert.equal(h.takeOver(s.time, s), true);
  assert.equal(h.takeOver(s.time + 1, s), false, 'once');
  h.check(s.time, h.checks.at(-1));
  let rows = handoverRows(h);
  assert.deepEqual(rows.map((r) => r.id), ['handover-checks', 'handover-query', 'handover-time', 'handover-defer', 'handover-fix']);
  assert.equal(rows[0].pass, false, 'a check left until after the takeover');
  assert.equal(rows[1].pass, true);
  assert.equal(rows[2].pass, true);
  assert.equal(rows[4].pass, null);
  s.steering.setTo(h.stated.course);
  s.step();
  rows = handoverRows(h, { over: true });
  assert.equal(rows[4].pass, true);
  // Nothing wrong: no fix row; a query that agrees is no fault; not taken over fails when over.
  const n = by.none.handover;
  n.query(3, 'mode');
  assert.deepEqual(handoverRows(n, { over: true }).map((r) => r.pass), [false, true, false, false]);
  // The relief deferred: taken over while she turns.
  const m = by.mode;
  m.own.rot = 15 / 60;
  m.handover.takeOver(30, m);
  assert.match(m.handover.deferWhy, /turning at 15°\/min/);
  assert.equal(handoverRows(m.handover)[3].pass, false);
  // Without the drill: nothing.
  const off = createSession(istanbul, { seed: 1 });
  assert.equal(off.handover.drill, false);
  assert.deepEqual(handoverRows(off.handover), []);
  assert.equal(off.encounters.orders.length, 0);
});

test('watch handover: a vessel closing defers the relief', () => {
  const s = createSession(istanbul, { seed: 3, handover: 'on', density: 'light' });
  const own = s.own, a = own.heading * Math.PI / 180;
  // A vessel 2 NM dead ahead, coming straight at her.
  s.traffic.ships.length = 0;
  s.traffic.ships.push({ e: own.e + Math.sin(a) * 2 * NM, n: own.n + Math.cos(a) * 2 * NM, heading: own.heading + 180, speed: 10 * KN });
  s.handover.takeOver(20, s);
  assert.match(s.handover.deferWhy, /a vessel closing to 0\.0 NM in \d+ min/);
});
