import test from 'node:test';
import assert from 'node:assert/strict';
import { createSteerTest, steerTestRows, steerTestLine, pumpKey, STEER_TEST_GUIDE } from '../js/steer-test.js';
import { createFaults } from '../js/faults.js';
import { rudderRate } from '../js/colreg/sim-core.js';
import { createSession } from '../js/sim.js';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

const G = STEER_TEST_GUIDE;

/** Swings the rudder from hard a-port across to 30° starboard at `rate` (°/s), feeding the test. */
function swing(t, { rate, pumps, from = -35, to = 30, t0 = 0 }) {
  let time = t0, r = from;
  t.step(time, { rudder: r, pumps, mode: 'hand' });
  while (r < to) {
    time += 0.1; r = Math.min(to, r + rate * 0.1);
    t.step(time, { rudder: r, pumps, mode: 'hand' });
  }
  return time;
}

test('steering gear test: the pumps running as a key', () => {
  assert.deepEqual([[true, true], [true, false], [false, true], [false, false]].map(pumpKey), ['both', 'p1', 'p2', null]);
});

test('steering gear test: each run timed from hard over to 30° the other side, by the pumps running', () => {
  const t = createSteerTest({ drill: true, rng: () => 0.9 });
  assert.equal(t.slow, null);
  assert.equal(t.truth, 'ready');
  swing(t, { rate: 2.4, pumps: [true, true] });
  assert.ok(Math.abs(t.runs.both - (64.5 - 0.5) / 2.4) < 0.15, String(t.runs.both));
  swing(t, { rate: 1.2, pumps: [true, false], t0: 100 });
  assert.ok(t.runs.p1 > 50 && t.runs.p1 < 55, String(t.runs.p1));
  assert.equal(t.timed, false);
  // A run whose pumps change part way does not count.
  let time = 200;
  t.step(time, { rudder: -35, pumps: [false, true], mode: 'hand' });
  t.step(time += 5, { rudder: -20, pumps: [true, true], mode: 'hand' });
  t.step(time += 25, { rudder: 30, pumps: [true, true], mode: 'hand' });
  assert.equal(t.runs.p2, null);
  // Nor one the rudder never left hard over for.
  swing(t, { rate: 1.2, pumps: [false, true], from: -20, t0: 300 });
  assert.equal(t.runs.p2, null);
  swing(t, { rate: 1.2, pumps: [false, true], t0: 400 });
  assert.equal(t.timed, true);
  assert.match(steerTestLine(t), /Pump 1 alone 5\d\.\d s · Pump 2 alone 5\d\.\d s · Both pumps 26\.\d s\. Still to do: NFU and AUTO, the steering gear room\./);
});

test('steering gear test: NFU both ways, the autopilot, the call and the verdict make the debrief', () => {
  const t = createSteerTest({ drill: true, rng: (() => { const v = [0.1, 0.8]; return () => v.shift(); })() });
  assert.equal(t.slow, 1);
  assert.deepEqual(t.health, [1, G.slowShare]);
  // A verdict before the runs are timed is refused.
  assert.equal(t.decide(10, 'ready'), false);
  for (const [k, p] of [['p1', [true, false]], ['p2', [false, true]], ['both', [true, true]]]) swing(t, { rate: k === 'both' ? 2 : 1, pumps: p, t0: k.length * 100 });
  for (const r of [-12, 0, 11]) t.step(500, { rudder: r, pumps: [true, true], mode: 'nfu' });
  assert.equal(t.controls, false);
  t.step(510, { rudder: 6, pumps: [true, true], mode: 'auto' });
  assert.equal(t.controls, true);
  assert.match(t.call(520, { rudder: -20.4, pumps: [true, false] }), /rudder 20° port by the local indicator, pump 1 running/);
  assert.equal(t.decide(530, 'ready'), true);
  assert.equal(t.decide(531, 'slow2'), false, 'one verdict');
  const rows = steerTestRows(t, { over: true });
  assert.deepEqual(rows.map((r) => r.pass), [true, true, true, false]);
  assert.match(rows[3].value, /Ready for sea at 08:50; the gear: pump 2 slow/);
  // Off: no rows, and nothing watched.
  const off = createSteerTest();
  off.step(0, { rudder: -35, pumps: [true, true], mode: 'hand' });
  assert.deepEqual(steerTestRows(off), []);
});

test('steering pumps: one pump moves the rudder at half its rate, a slow one slower, none not at all', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 0, rudder: 0, helm: 35, telegraph: 0, engine: 0, spec: { L: 300 } };
  const f = createFaults(own, { steering: { mode: 'hand' } });
  const rate = rudderRate(300);
  const stepOnce = (dt = 1) => { own.helm = 35; f.mark(); f.before(dt); const moved = own.rudder; f.after(dt); return moved; };
  // Both sound: the faults leave the rudder to the ship model (the helm is still its order).
  f.mark(); f.before(1);
  assert.equal(own.helm, 35); f.after(1);
  f.setPump(1, false);
  own.rudder = 0;
  assert.ok(Math.abs(stepOnce() - rate * 0.5) < 1e-9);
  f.pumpHealth = [G.slowShare, 1];
  own.rudder = 0;
  assert.ok(Math.abs(stepOnce() - rate * 0.5 * G.slowShare) < 1e-9);
  f.setPump(0, false);
  own.rudder = 4;
  assert.equal(stepOnce(), 4);
  assert.equal(own.helm, 35, 'the helm order is kept');
});

test('steering gear test: the drill starts her stopped, solo, the slow pump wired to the gear', () => {
  const area = load('istanbul');
  const seeds = [1, 2, 3, 4, 5, 6].map((seed) => createSession(area, { seed, steer: 'test' }));
  for (const s of seeds) {
    assert.equal(s.steerTest.drill, true);
    assert.equal(s.own.speed, 0);
    assert.equal(s.own.telegraph, 0);
    assert.equal(s.faults.pumpHealth, s.steerTest.health);
  }
  assert.ok(seeds.some((s) => s.steerTest.slow !== null) && seeds.some((s) => s.steerTest.slow === null));
  // Hard a-port, then 30° starboard, on two sound pumps or the slow one alone: the session times it.
  const s = seeds.find((x) => x.steerTest.slow !== null);
  const k = s.steerTest.slow;
  s.faults.setPump(1 - k, false);
  s.setHelm(-35);
  for (let i = 0; i < 60 * 12; i++) s.step();
  s.setHelm(30);
  for (let i = 0; i < 180 * 12; i++) s.step();
  const run = s.steerTest.runs[k === 0 ? 'p1' : 'p2'];
  assert.ok(run > 64 / (rudderRate(s.own.spec.L) * 0.5 * G.slowShare) - 1 && run < 64 / (rudderRate(s.own.spec.L) * 0.5 * G.slowShare) + 1, String(run));
  // Not in the passage's runs.
  assert.equal(createSession(area, { seed: 1 }).steerTest.drill, false);
});
