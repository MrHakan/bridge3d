import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { createTugs, tugFor, tugPhrase, TUG_GUIDE } from '../js/tugs.js';
import { KN } from '../js/colreg/sim-core.js';

const spec = { L: 200, B: 32 };
const norm180 = (a) => ((a + 540) % 360) - 180;

/** Run the tugs alone for `seconds` from `time`, in quarter-second steps; the time at the end. */
function wait(t, time, seconds) {
  for (let i = 0; i < seconds * 4; i++) t.step(0.25, (time += 0.25));
  return time;
}

test('tugs: the tug sent goes with her size, and the orders are SMCP', () => {
  assert.equal(tugFor(800).bp, 15);
  assert.equal(tugFor(44000).bp, 60);
  assert.equal(tugFor(190000).kind, 'large ASD tug');
  const t = createTugs(spec, 40000);
  const [fore, aft] = t.assign([{ station: 'fore', side: 'starboard' }, { station: 'aft', side: 'starboard' }]);
  assert.equal(tugPhrase(fore, 'fast'), 'Forward tug, make fast on the starboard bow.');
  assert.equal(tugPhrase(aft, 'fast'), 'After tug, make fast on the starboard quarter.');
  assert.equal(tugPhrase(fore, 'pull', 0.5), 'Forward tug, pull half.');
  assert.equal(tugPhrase(aft, 'push', 1), 'After tug, push full.');
  assert.equal(tugPhrase(aft, 'letgo'), 'After tug, let go.');
  assert.throws(() => t.assign([{ station: 'fore', side: 'port' }, { station: 'fore', side: 'starboard' }]), /Two tugs/);
  assert.throws(() => t.assign([{ station: 'midships', side: 'port' }]), /No such tug station/);
});

test('tugs: a tug answers late, makes fast, and her pull builds up slowly and eases off twice as fast', () => {
  const t = createTugs(spec, 40000);
  t.assign([{ station: 'fore', side: 'starboard' }]);
  const tug = t.tugs[0];
  assert.deepEqual(t.order('fore', 'pull', 1, 0), { ok: false, why: 'Forward tug is not fast' });
  assert.equal(t.order('fore', 'fast', 1, 0).ok, true);
  let time = wait(t, 0, TUG_GUIDE.answerS - 1);
  assert.equal(tug.status, 'standby', 'not answered yet');
  time = wait(t, time, 2);
  assert.equal(tug.status, 'making fast');
  time = wait(t, time, TUG_GUIDE.makeFastS);
  assert.equal(tug.status, 'fast');
  assert.deepEqual(t.take().map((e) => e.kind), ['order', 'answer', 'fast']);
  t.order('fore', 'pull', 0.5, time);
  time = wait(t, time, TUG_GUIDE.answerS);
  assert.equal(tug.target, 0.5);
  time = wait(t, time, 5);
  assert.ok(Math.abs(tug.power - 5 * TUG_GUIDE.buildPerS) < 0.01, `${tug.power}`);
  time = wait(t, time, 30);
  assert.equal(tug.power, 0.5);
  t.order('fore', 'stop', 1, time);
  time = wait(t, time, TUG_GUIDE.answerS + 0.5 / (2 * TUG_GUIDE.buildPerS) + 0.5);
  assert.equal(tug.power, 0);
  t.order('fore', 'letgo', 1, time);
  time = wait(t, time, TUG_GUIDE.answerS + TUG_GUIDE.letGoS + 1);
  assert.equal(tug.status, 'standby');
  assert.equal(t.take().at(-1).text, 'Forward tug: all clear.');
});

test('tugs: a pull draws her to the tug\'s side, a push sets her off it, about the tug\'s station; they fade with her way', () => {
  const t = createTugs(spec, 40000);
  const [fore, aft] = t.assign([{ station: 'fore', side: 'starboard' }, { station: 'aft', side: 'port' }]);
  assert.equal(t.forces(0), null);
  fore.status = aft.status = 'fast';
  fore.mode = 'pull'; fore.power = 1;
  let F = t.forces(0);
  const full = 60 * 1000 * 9.81;
  assert.deepEqual([F.X, Math.round(F.Y), Math.round(F.N)], [0, Math.round(full), Math.round(full * 0.42 * spec.L)]);
  aft.mode = 'push'; aft.power = 1;
  // The after tug pushing from port sets her stern to starboard: together, she moves bodily to starboard.
  F = t.forces(0);
  assert.equal(Math.round(F.Y), Math.round(2 * full));
  assert.ok(Math.abs(F.N) < 1e-6 * full);
  assert.ok(Math.abs(t.forces(3 * KN).Y / F.Y - 0.75) < 1e-9);
  assert.equal(Math.abs(t.forces(TUG_GUIDE.fadeKn * KN).Y), 0);
  // Where they lie: the forward tug on her line off the starboard bow, the after tug against her port quarter.
  const [pf, pa] = t.positions({ e: 0, n: 0, heading: 0 });
  assert.deepEqual([Math.round(pf.e), Math.round(pf.n), pf.heading], [16 + TUG_GUIDE.line, 84, 90]);
  assert.deepEqual([Math.round(pa.e), Math.round(pa.n), pa.heading], [-22, -84, 270]);
});

/** A session stopped in open water, calm, no wind, with tugs fast at `stations` on her starboard side. */
async function stopped(ship, hull, stations = []) {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 3, density: 'light', sea: 'calm', ship, hull, familiarise: true });
  const own = s.own;
  own.telegraph = 0; own.engine = 0; own.speed = 0; own.rot = 0; own.drift = [0, 0]; own.env.windKn = 0;
  if (s.hull.mmg) s.hull.mmg.state.v = 0;
  s.tugs.assign(stations.map((station) => ({ station, side: 'starboard' })));
  for (const st of stations) s.tugs.order(st, 'fast', 1, s.time);
  for (let i = 0; i < 4 * (TUG_GUIDE.answerS + TUG_GUIDE.makeFastS + 1); i++) s.step(0.25);
  assert.ok(s.tugs.tugs.every((t) => t.status === 'fast'));
  return s;
}

function sideways(s, seconds) {
  const { e, n, heading } = s.own, h = heading * Math.PI / 180;
  for (let i = 0; i < seconds * 4 && !s.result; i++) s.step(0.25);
  return { across: (s.own.e - e) * Math.cos(h) - (s.own.n - n) * Math.sin(h), turn: norm180(s.own.heading - heading) };
}

test('tugs: stopped, on the thruster alone a big ship turns as published, 90° in two to ten minutes', async () => {
  // Published rates of turn on the bow thruster alone at no way: about 0.1–0.3°/s for ships of 150–300 m.
  for (const ship of ['container', 'tanker']) {
    const s = await stopped(ship, 'mmg');
    s.setThruster(1);
    const h0 = s.own.heading;
    let t90 = null;
    for (let i = 0; i < 4 * 600 && t90 == null; i++) { s.step(0.25); if (norm180(s.own.heading - h0) >= 90) t90 = i / 4; }
    assert.ok(t90 > 120 && t90 < 600, `${ship}: ${t90} s`);
  }
});

test('tugs: two pulling full set a stopped ship bodily to their side; the forward one alone turns her bow to it', async () => {
  const s = await stopped('container', 'mmg', ['fore', 'aft']);
  s.tugs.order('fore', 'pull', 1, s.time); s.tugs.order('aft', 'pull', 1, s.time);
  const both = sideways(s, 180);
  assert.ok(both.across > 30 && both.across < 150, `${both.across.toFixed(1)} m`);
  assert.ok(Math.abs(both.turn) < 10, `${both.turn.toFixed(1)}°`);
  assert.ok(s.record.events.some((e) => e.text === 'To the tugs: Forward tug, pull full.'));
  assert.ok(s.record.events.some((e) => e.text === 'Forward tug: pull full.'));
  const one = await stopped('container', 'mmg', ['fore']);
  one.tugs.order('fore', 'pull', 1, one.time);
  assert.ok(sideways(one, 120).turn > 20);
  const push = await stopped('container', 'mmg', ['shoulder']);
  push.tugs.order('shoulder', 'push', 1, push.time);
  const p = sideways(push, 120);
  assert.ok(p.across < -5 && p.turn < -5, `${p.across.toFixed(1)} m, ${p.turn.toFixed(1)}°`);
});

test('tugs: on the steering model they set her sideways too', async () => {
  const s = await stopped('container', 'steering', ['fore', 'aft']);
  s.tugs.order('fore', 'pull', 1, s.time); s.tugs.order('aft', 'pull', 1, s.time);
  const both = sideways(s, 180);
  assert.ok(both.across > 30 && both.across < 200, `${both.across.toFixed(1)} m`);
  assert.ok(Math.abs(both.turn) < 10, `${both.turn.toFixed(1)}°`);
});
