// The sea trials drill (js/sea-trials.js): a scripted officer runs each trial on her session with the real
// helm and telegraph, as the panel calls the orders, and the drill's figures are the tests' sea trials' own
// (tests/sea-trials.test.mjs: the same meters on the same ship alone). A trial run wrong is reported, not passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { createOwnShip, stepOwnShip } from '../js/colreg/sim-core.js';
import {
  TRIALS, TRIALS_GUIDE, IMO_STANDARDS, steadyAhead, turnMeter, zigZagMeter, stopMeter, runTrial,
  trialChecks, trialPassed, trialsPrompt, seaTrialsRows, seaTrialsTask, createSeaTrials
} from '../js/sea-trials.js';

const area = await loadArea('ocean');
const G = TRIALS_GUIDE;
const open = (ship, hull = 'steering', extra = {}) => createSession(area, { seed: 5, ship, hull, trials: 'on', ...extra });

/** The same trial on a copy of her alone, as tests/sea-trials.test.mjs runs it: her spec, her loading, her hull model. */
function alone(s, id) {
  const tr = TRIALS[id], spec = s.own.spec;
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: G.ahead });
  st.trial = s.hull.trial ? s.hull.trial() : stepOwnShip;
  steadyAhead(st, st.trial);
  if (tr.kind === 'stop') { st.telegraph = G.astern; return runTrial(st, stopMeter(st), { maxS: 7200 }); }
  st.helm = tr.side * tr.rudder;
  return runTrial(st, tr.kind === 'turn' ? turnMeter(st, tr.side) : zigZagMeter(st, tr.rudder, tr.side), { maxS: 3600 });
}

/**
 * The officer runs trial `id`: picks it, waits out the steady approach (unless `early`), gives its first
 * order (`helm`, or the trial's), and then each execute the panel calls, until the drill has it measured.
 */
function runIt(s, id, { early = false, helm = null, during = null } = {}) {
  const d = s.trials, tr = TRIALS[id];
  assert.equal(d.choose(id), true);
  for (let i = 0; !early && !d.ready && i < 12 * 3600; i++) s.step();
  if (!early) assert.match(trialsPrompt(d, s.own), /Execute now/);
  if (tr.kind === 'stop') { if (helm !== null) s.setHelm(helm); s.setTelegraph(G.astern); }
  else s.setHelm(helm ?? tr.side * tr.rudder);
  for (let i = 0; d.run || i === 0; i++) {
    s.step();
    const m = d.run?.meter;
    if (m?.kind === 'zigzag' && helm === null) s.setHelm(m.helm);
    during?.(s, i);
    assert.ok(i < 4 * 3600, 'the trial never ended');
  }
  return d.results[id];
}

const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: drill ${a}, alone ${b}`);

for (const [ship, hull] of [['container', 'steering'], ['container', 'mmg'], ['tanker', 'mmg'], ['tug', 'steering']]) {
  test(`sea trials drill: ${ship} (${hull}): each trial measured as the tests' sea trials measure it`, () => {
    for (const id of Object.keys(TRIALS)) {
      const s = open(ship, hull);
      assert.equal(s.trials.drill, true);
      assert.equal(s.traffic.ships.length, 0, 'no traffic');
      assert.equal(s.own.env.windKn, 0, 'no wind');
      // Her approach run is done: at full ahead, steady.
      assert.equal(s.own.telegraph, G.ahead);
      const r = runIt(s, id), m = r.meter, ref = alone(s, id), L = m.L;
      assert.equal(r.complete, true, id);
      assert.deepEqual(r.faults, [], id);
      assert.ok(r.approachS >= G.approachS, `${id}: approach ${r.approachS} s`);
      if (m.kind === 'turn') {
        for (const k of ['advance', 'transfer', 'tactical']) close(m[k] / L, ref[k] / L, 0.01, `${id} ${k} (L)`);
        for (const k of ['t10', 't90', 't180', 't360']) close(m[k], ref[k], 1, `${id} ${k} (s)`);
      } else if (m.kind === 'zigzag') {
        assert.equal(m.over.length, 2);
        for (const i of [0, 1]) close(m.over[i], ref.over[i], 0.1, `${id} overshoot ${i + 1} (°)`);
        close(m.LV, ref.LV, 0.05, `${id} L/V (s)`);
        close(m.reach1 / L, ref.reach1 / L, 0.01, `${id} run to the second execute (L)`);
      } else {
        close(m.dist / L, ref.dist / L, 0.02, 'track reach (L)');
        close(m.time, ref.time, 1, 'time to stop (s)');
      }
      // Against the standards where they apply (her length), and the trial is passed: every own ship meets them.
      assert.equal(s.trials.imo, L >= IMO_STANDARDS.minL);
      const checks = trialChecks(s.trials, r);
      assert.ok(checks.some((c) => c.limit), id);
      for (const c of checks) assert.ok(s.trials.imo ? c.pass !== false : c.pass === null, `${id} ${c.name}: ${c.value} ${c.limit}`);
      assert.equal(trialPassed(s.trials, r), true, id);
      // Her poster's figures for the turning circles and the crash stop: the same ship, the same trial.
      if (m.kind === 'turn') close(Number.parseFloat(checks.find((c) => c.id === 'tactical').poster), m.tactical / L, 0.05, 'poster tactical (L)');
      if (m.kind === 'stop') close(Number.parseFloat(checks.find((c) => c.id === 'reach').poster), m.dist / L, 0.1, 'poster track reach (L)');
      const rows = seaTrialsRows(s.trials);
      assert.deepEqual(rows.map((x) => [x.id, x.pass]), [[`trials-${id}`, true]]);
    }
  });
}

test('sea trials drill: one session runs them all in turn, steadying her again between them', () => {
  const s = open('container');
  assert.match(seaTrialsTask(s.trials), /^Run her sea trials \(IMO MSC\.137\(76\)\)/);
  assert.deepEqual(seaTrialsRows(s.trials).map((r) => [r.id, r.pass]), [['trials-none', null]]);
  assert.match(trialsPrompt(s.trials, s.own), /^Pick a trial/);
  for (const id of Object.keys(TRIALS)) {
    if (id === 'stop') s.setTelegraph(G.ahead);
    s.setHelm(0);
    const r = runIt(s, id);
    assert.deepEqual(r.faults, [], id);
    // After the stop she rings full ahead again; after a turn she comes back to midships, as above.
    if (id === 'stop') assert.ok(s.own.speed <= 0.05);
  }
  const rows = seaTrialsRows(s.trials, { over: true });
  assert.deepEqual(rows.map((r) => r.id), Object.keys(TRIALS).map((id) => `trials-${id}`));
  assert.ok(rows.every((r) => r.pass === true), JSON.stringify(rows));
  assert.match(rows.find((r) => r.id === 'trials-turnStbd').value, /^Advance \d\.\d\d L, tactical diameter \d\.\d\d L$/);
  assert.match(rows.find((r) => r.id === 'trials-zz10').value, /^Overshoots \d+\.\d° and \d+\.\d° \(L\/V \d+\.\d s\)$/);
  assert.match(rows.find((r) => r.id === 'trials-stop').value, /^Track reach \d+\.\d\d L in \d+:\d\d$/);
  assert.equal(s.trials.log.length, 5);
});

test('sea trials drill: a trial botched is reported and not passed', () => {
  const failed = (r, re) => {
    assert.ok(r.faults.some((f) => re.test(f)), r.faults.join(' | '));
  };
  // The rudder put over before she has been steady for two minutes.
  let s = open('container');
  s.step(); s.step();
  let r = runIt(s, 'turnStbd', { early: true });
  failed(r, /^Not steady on the approach: 0:00 of the 2:00/);
  assert.equal(trialPassed(s.trials, r), false);
  assert.equal(seaTrialsRows(s.trials)[0].pass, false);
  assert.match(seaTrialsRows(s.trials)[0].value, /Not steady on the approach/);
  // 20° of rudder on the 10°/10° zig-zag, and never shifted.
  s = open('container', 'mmg');
  r = runIt(s, 'zz10', { helm: 20 });
  failed(r, /^Wrong rudder: 20° to starboard at 0:05, 10° to starboard wanted/);
  assert.equal(trialPassed(s.trials, r), false);
  // The wrong side for a turning circle to port.
  s = open('container');
  r = runIt(s, 'turnPort', { helm: 35 });
  failed(r, /^Wrong rudder: 35° to starboard at 0:05, 35° to port wanted/);
  // A late counter-rudder in the zig-zag: the execute called, the helm left where it was for 10 s.
  s = open('container');
  let late = null;
  r = runIt(s, 'zz20', { helm: 20, during: (x) => {
    const m = x.trials.run?.meter;
    if (!m) return;
    const due = m.executes.at(-1);
    if (due > 0 && late === null) late = due;
    if (late !== null && m.t - late >= 10) x.setHelm(m.helm);
    else if (late !== null && m.executes.length > 2) x.setHelm(m.helm);
  } });
  failed(r, /^Wrong rudder: 20° to starboard at \d+:\d\d, 20° to port wanted from \d+:\d\d/);
  // The crash stop with the helm put over, and a turn with the engine eased.
  s = open('container');
  r = runIt(s, 'stop', { helm: 20 });
  failed(r, /^The rudder not kept amidships/);
  s = open('container');
  r = runIt(s, 'turnStbd', { during: (x, i) => { if (i === 40) x.setTelegraph(3); } });
  failed(r, /^The engine taken off full ahead \(0:10\)/);
  assert.equal(seaTrialsRows(s.trials)[0].pass, false);
  // Nothing finished by the end of the run: a failed row.
  s = open('container');
  assert.deepEqual(seaTrialsRows(s.trials, { over: true }).map((x) => [x.id, x.pass]), [['trials-none', false]]);
});

test('sea trials drill: what the panel calls, giving a trial up, and the frame moving under a trial', () => {
  const s = open('container', 'steering', { rebaseM: 400, rebaseGridDeg: 0.002 });
  const d = s.trials;
  d.choose('zz10');
  // Off full ahead the approach starts again.
  s.setTelegraph(3);
  for (let i = 0; i < 40; i++) s.step();
  assert.match(trialsPrompt(d, s.own), /^Approach: ring full ahead/);
  s.setTelegraph(G.ahead);
  s.step();
  assert.match(trialsPrompt(d, s.own), /^Approach: full ahead, working up to her test speed: \d+\.\d of \d+\.\d kn\.$/);
  for (let i = 0; !d.atSpeed(s.own); i++) s.step();
  for (let i = 0; i < 40; i++) s.step();
  assert.match(trialsPrompt(d, s.own), /^Approach: full ahead, steady on 090° with the least helm: 0:\d\d of 2:00\.$/);
  // Given up: nothing kept, and she steadies her for it again.
  for (let i = 0; !d.ready; i++) s.step();
  s.setHelm(10);
  s.step();
  assert.equal(d.phase, 'run');
  assert.match(trialsPrompt(d, s.own), /^Helm 10° to starboard: next execute at 10° to starboard of the base course/);
  assert.equal(d.abandon(), true);
  assert.equal(d.results.zz10, undefined);
  assert.equal(d.phase, 'approach');
  s.setHelm(0);
  // The frame moves every 400 m here: the turn is measured through it as on a ship alone.
  const rev = s.frameRev;
  d.choose('turnStbd');
  const r = runIt(s, 'turnStbd');
  assert.ok(s.frameRev > rev, 'the frame moved');
  const ref = alone(s, 'turnStbd');
  close(r.meter.tactical / r.meter.L, ref.tactical / ref.L, 0.02, 'tactical diameter through the frame moves (L)');
  // Her track for the plot: from the order to 360°, every few seconds.
  const m = r.meter;
  assert.ok(m.points > 20 && m.points <= G.plotMax);
  assert.equal(m.plot[0], 0);
  assert.ok(Math.abs(m.plot[4 * (m.points - 1) + 3] - 360) < 2);
});

test('sea trials drill: off, or with nothing of hers, is nothing', () => {
  const s = createSession(area, { seed: 5, ship: 'container' });
  assert.equal(s.trials.drill, false);
  assert.deepEqual(seaTrialsRows(s.trials, { over: true }), []);
  assert.equal(seaTrialsTask(s.trials), '');
  assert.equal(createSeaTrials({ drill: true }).drill, false);
  // Familiarisation and the steering gear test leave it out.
  assert.equal(createSession(area, { seed: 5, trials: 'on', familiarise: true }).trials.drill, false);
  assert.equal(createSession(area, { seed: 5, trials: 'on', steer: 'test' }).trials.drill, false);
  // The plot keeps every other point when it is full, and takes them half as often.
  const st = { e: 0, n: 0, heading: 0, speed: 5, spec: { L: 100 } };
  const m = stopMeter(st, { ...G, plotMax: 8, plotS: 1 });
  for (let t = 1; t <= 20; t++) { st.n += 5; m.sample(t, st); }
  assert.ok(m.points <= 8);
  assert.equal(m.plot[0], 0);
  assert.ok(m.plotS > 1);
});
