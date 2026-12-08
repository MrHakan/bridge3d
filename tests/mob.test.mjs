import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession, SESSION_DEFAULTS, MOB_DRILLS } from '../js/sim.js';
import { KN } from '../js/colreg/sim-core.js';
import { createMob, classifyTurn, mobRows, MOB_GUIDE } from '../js/mob.js';
import { assess, createCoach } from '../js/exercise.js';

const openSea = await loadArea('imazu');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };
const until = (s, cond, limit = 3600) => { const end = s.time + limit; while (!cond() && s.time < end && !s.result) s.step(); return cond(); };
const delta = (a, b) => ((b - a) % 360 + 540) % 360 - 180;

/** A drill session with nobody else about: the person goes over at a seeded time in the first minutes. */
function drill(seed = 7) {
  const s = createSession(openSea, { mob: 'drill', density: 'light', seed, drill: 1 });
  s.traffic.ships.length = 0;
  assert.ok(until(s, () => s.mob.state === 'overboard', MOB_GUIDE.fallS[1] + 5), 'someone goes over the side');
  return s;
}

/** Williamson: hard over to the person's side, at 60° hard over the other way, midships 20° short of the reciprocal. */
function williamson(s) {
  const side = s.mob.side, h0 = s.mob.h0;
  s.setHelm(side * 35);
  until(s, () => side * delta(h0, s.own.heading) >= 60, 600);
  s.setHelm(-side * 35);
  until(s, () => Math.abs(delta(h0 + 180, s.own.heading)) <= 20, 900);
  s.setHelm(0);
  run(s, 60);
}

test('man overboard: off by default, a choice in the setup', () => {
  assert.equal(SESSION_DEFAULTS.mob, 'off');
  assert.deepEqual(Object.keys(MOB_DRILLS), ['off', 'drill']);
  const s = createSession(openSea, { seed: 3 });
  run(s, MOB_GUIDE.fallS[1] + 10);
  assert.equal(s.mob.state, 'idle', 'no drill unless chosen');
  assert.deepEqual(mobRows(s.mob), []);
});

test('man overboard: the person goes over beside the hull, abaft the bow, and the lookout reports it', () => {
  const s = drill();
  const m = s.mob, own = s.own;
  assert.ok(m.fallTime >= MOB_GUIDE.fallS[0] && m.fallTime <= MOB_GUIDE.fallS[1] + 0.5);
  const h = own.heading * Math.PI / 180, de = m.person.e - own.e, dn = m.person.n - own.n;
  const off = de * Math.cos(h) - dn * Math.sin(h);
  assert.equal(Math.sign(off), m.side, 'on the reported side');
  assert.ok(Math.abs(off) > own.spec.B / 2 && Math.abs(off) < own.spec.B / 2 + 10, 'just clear of the side');
  assert.ok(s.record.events.some((e) => /Man overboard, (port|starboard) side!/.test(e.text)));
  // Either side, by the seed.
  const sides = new Set([1, 2, 3, 4].map((seed) => { const d = createMob({ seed, drill: true, own: { ...own } }); d.step(0.1, MOB_GUIDE.fallS[1], {}); return d.side; }));
  assert.deepEqual([...sides].sort(), [-1, 1]);
});

test('man overboard: the Williamson turn brings her back down her own track to the person', () => {
  const s = drill();
  const fall = { ...s.mob.person };
  s.mob.markPosition(s.time);
  williamson(s);
  assert.equal(s.mob.turn().kind, 'williamson', s.mob.turn().label);
  // Back on the reciprocal she passes close to where the person went over (a Williamson returns down
  // the track); the person has drifted downwind meanwhile, still within a ship's length.
  let closest = Infinity, closestFall = Infinity;
  until(s, () => {
    const d = Math.hypot(s.own.e - s.mob.person.e, s.own.n - s.mob.person.n);
    closest = Math.min(closest, d);
    closestFall = Math.min(closestFall, Math.hypot(s.own.e - fall.e, s.own.n - fall.n));
    return closest < 400 && d > closest + 100;
  }, 1500);
  assert.ok(closestFall < 0.4 * s.own.spec.L, `${closestFall.toFixed(0)} m from the fall, L ${s.own.spec.L} m`);
  assert.ok(closest < s.own.spec.L, `${closest.toFixed(0)} m from the person`);
  assert.equal(s.mob.state, 'overboard', 'not run over: the stern was swung clear');
});

test('man overboard: the recovery turns told apart from the heading trace', () => {
  const trace = (steps) => {
    const out = []; let h = 0, t = 0;
    for (const [to, rudder] of steps) { const d = Math.sign(to - h) || 1; while (Math.abs(to - h) > 1e-9) { h += d * Math.min(2, Math.abs(to - h)); out.push({ t: t++, heading: ((h % 360) + 360) % 360, rudder }); } }
    return out;
  };
  // Williamson to starboard: 60° to starboard, then to port to the reciprocal (heading 180, a net 180° turn).
  assert.equal(classifyTurn(trace([[60, 35], [-180, -35]]), 0).kind, 'williamson');
  // Anderson: 250° one way.
  assert.equal(classifyTurn(trace([[250, 35]]), 0).kind, 'anderson');
  // Scharnow: 240° one way, then back the other way to the reciprocal (net 180°).
  assert.equal(classifyTurn(trace([[240, 35], [180, -35]]), 0).kind, 'scharnow');
  // A round turn of 90° is none of them; no turn at all is none.
  assert.equal(classifyTurn(trace([[90, 35]]), 0).kind, 'other');
  assert.equal(classifyTurn(trace([[5, 5]]), 0).kind, 'none');
  // To port works the same.
  const port = classifyTurn(trace([[-60, -35], [180, 35]]), 0);
  assert.equal(port.kind, 'williamson');
  assert.equal(port.side, -1);
});

test('man overboard: the rescue boat waits for 5 kn, goes for the person and brings them home', () => {
  const s = drill();
  s.mob.markPosition(s.time);
  // At sea speed she cannot be launched.
  assert.match(s.mob.launch(s.time, s.sensors().stw), /Too fast to launch/);
  assert.equal(s.mob.boat.state, 'stowed');
  williamson(s);
  s.setTelegraph(0);
  assert.ok(until(s, () => s.sensors().stw <= MOB_GUIDE.launchMaxKn, 1800), 'she slows down');
  assert.equal(s.mob.launch(s.time, s.sensors().stw), null);
  assert.equal(s.mob.boat.state, 'lowering');
  // Ready no sooner than 5 minutes after the alarm (SOLAS), and a minute to lower.
  assert.ok(s.mob.boat.launchAt >= s.mob.reportAt + MOB_GUIDE.readyS - 1e-6);
  assert.ok(until(s, () => s.mob.boat.state === 'out', 900));
  assert.ok(until(s, () => s.mob.person.inBoat, 1800), s.mob.status(s.time));
  assert.ok(until(s, () => !!s.result, 1800), s.mob.status(s.time));
  assert.equal(s.mob.state, 'recovered');
  assert.equal(s.result.kind, 'success');
  assert.match(s.result.text, /person recovered/);
  const rows = Object.fromEntries(assess(s).map((r) => [r.id, r]));
  assert.equal(rows['mob-mark'].pass, true);
  assert.equal(rows['mob-rudder'].pass, true);
  assert.equal(rows['mob-turn'].pass, true);
  assert.ok(rows['mob-recovered'].pass !== null);
  assert.equal(rows.done, undefined, 'the recovery takes the passage\'s place');
  assert.ok(s.record.events.some((e) => /Person recovered on board/.test(e.text)));
});

test('man overboard: helm to the wrong side swings the stern onto the person', () => {
  const s = drill(11);
  s.setHelm(-s.mob.side * 35);
  run(s, 120);
  const rows = Object.fromEntries(mobRows(s.mob).map((r) => [r.id, r]));
  assert.equal(rows['mob-rudder'].pass, false);
  assert.match(rows['mob-rudder'].value, /wrong side/);
  assert.equal(rows['mob-mark'].pass, false);
});

test('man overboard: a person under the stern with the propeller turning is lost', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 3, engine: 0.4, rudder: 0, spec: { L: 200, B: 32 } };
  const m = createMob({ seed: 1, own });
  m.start({ side: 1, time: 0 });
  m.person.e = 5; m.person.n = -90;
  assert.equal(m.step(1, 10, {}).kind, 'mob-lost');
  assert.match(m.lostText, /propeller/);
  // Engine stopped, the same place: the person is not hurt.
  const m2 = createMob({ seed: 1, own: { ...own, engine: 0 } });
  m2.start({ side: 1, time: 0 });
  m2.person.e = 5; m2.person.n = -90;
  assert.equal(m2.step(1, 10, {}), null);
});

test('man overboard: the person and the lifebuoy drift with the current and downwind', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 0, engine: 0, rudder: 0, spec: { L: 200, B: 32 } };
  const m = createMob({ seed: 1, own });
  m.start({ side: 1, time: 0 });
  const p0 = { ...m.person }, b0 = { ...m.lifebuoy };
  // A 1 kn set to the east and a wind from the north at 20 kn, for 10 minutes.
  for (let t = 1; t <= 600; t++) m.step(1, t, { current: () => [KN, 0], windFrom: 0, windKn: 20 });
  near(m.person.e - p0.e, 600 * KN, 1e-3);
  near(m.person.n - p0.n, -600 * (MOB_GUIDE.leewayWind * 20 + MOB_GUIDE.leewayKn) * KN, 1e-3);
  near(m.lifebuoy.e - b0.e, m.person.e - p0.e, 1e-9);
  // Not found within the hour: lost.
  const r = m.step(1, MOB_GUIDE.giveUpS, {});
  assert.equal(r.kind, 'mob-lost');
});

function near(a, b, tol) { assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`); }

test('man overboard: the training coach says what to do, with the keys', () => {
  const coach = createCoach();
  const base = { time: 300, sensors: { telegraph: 3 }, alerts: [], options: { ais: 'required' }, vis: { restricted: false }, ttCount: 1, ukc: null };
  const hint = coach.update({ ...base, mob: { state: 'overboard', side: -1 } });
  assert.equal(hint.id, 'mob');
  assert.match(hint.text, /Man overboard, port side! Rudder hard over to port.*\(O\).*Williamson.*\(L\) at 5 kn or less/);
});
