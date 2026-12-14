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
  // Done is done: a Williamson, then 60° more for a lee, is still a Williamson.
  assert.equal(classifyTurn(trace([[60, 35], [-180, -35], [-240, -35]]), 0).kind, 'williamson');
  // Anderson, then the helm the other way to check the swing: still an Anderson.
  assert.equal(classifyTurn(trace([[250, 35], [266, -15]]), 0).kind, 'anderson');
  // Round and round is not an Anderson.
  const round = classifyTurn(trace([[400, 35]]), 0);
  assert.equal(round.kind, 'other');
  assert.match(round.label, /round turn of 400°/);
  // A start of 20° the wrong way, then a full Williamson to starboard.
  const late = classifyTurn(trace([[-20, -10], [60, 35], [-180, -35]]), 0);
  assert.equal(late.kind, 'williamson');
  assert.equal(late.side, 1);
  // The counter is the helm order: on a slow rudder the order goes over at 60°, the rudder some 15° later.
  const lag = trace([[60, 35], [75, 35], [-180, -35]]).map((p) => ({ ...p, helm: p.heading >= 60 && p.heading <= 75 && p.t > 25 ? -35 : p.rudder }));
  assert.equal(classifyTurn(lag, 0).counterAt, 60);
  // A round turn of 180° with a little opposite helm from 100° is not a Williamson: she never swung back.
  assert.notEqual(classifyTurn(trace([[100, 35], [180, -10]]), 0).kind, 'williamson');
  // An Anderson is done at midships for 15 s, or the engine stopped: steering on for the person after it
  // (on round past 310°) does not undo it.
  const quiet = trace([[250, 35], [290, 0], [420, 25]]);
  assert.equal(classifyTurn(quiet, 0).kind, 'anderson');
  const stopped = trace([[255, 35], [410, 35]]).map((p, i) => ({ ...p, stop: i >= 127 }));
  assert.equal(classifyTurn(stopped, 0).kind, 'anderson');
  assert.equal(classifyTurn(trace([[255, 35], [410, 35]]), 0).kind, 'other');
  // Stop rung with the helm hard over the other way is a Scharnow coming back, not an Anderson.
  const scharnow = trace([[240, 35], [180, -35]]).map((p) => ({ ...p, stop: p.rudder < 0 }));
  assert.equal(classifyTurn(scharnow, 0).kind, 'scharnow');
  // A Scharnow is made coming back from beyond the reciprocal, not with the counter put on.
  assert.notEqual(classifyTurn(trace([[212, 35], [216, -35]]), 0).kind, 'scharnow');
  // Countered early, midships coming back and Stop rung: still a Scharnow.
  const early = trace([[215, 35], [200, -35], [150, 0]]).map((p) => ({ ...p, stop: p.rudder === 0 }));
  assert.equal(classifyTurn(early, 0).kind, 'scharnow', classifyTurn(early, 0).label);
  // Cut short with the counter still hard over: not an Anderson; a check of the swing still is.
  assert.equal(classifyTurn(trace([[240, 35], [236, -35]]), 0).kind, 'other');
  assert.equal(classifyTurn(trace([[250, 35], [266, -15]]), 0).kind, 'anderson');
});

test('man overboard: the boat ordered away early does not cut the Williamson short', () => {
  for (const ship of ['ferry', 'tug']) {
    const s = createSession(openSea, { mob: 'drill', density: 'light', seed: 7, drill: 1, ship });
    s.traffic.ships.length = 0;
    assert.ok(until(s, () => s.mob.state === 'overboard', MOB_GUIDE.fallS[1] + 5));
    const side = s.mob.side, h0 = s.mob.h0;
    // Williamson, Stop rung as she swings back through the original heading, the boat ordered as soon as it can be.
    const tryLaunch = () => { if (s.mob.boat.state === 'stowed' && s.sensors().stw <= MOB_GUIDE.launchMaxKn) s.mob.launch(s.time, s.sensors().stw); };
    s.setHelm(side * 35);
    until(s, () => side * delta(h0, s.own.heading) >= 60, 600);
    s.setHelm(-side * 35);
    until(s, () => side * delta(h0, s.own.heading) <= 0, 900);
    s.setTelegraph(0);
    until(s, () => { tryLaunch(); return Math.abs(delta(h0 + 180, s.own.heading)) <= 20; }, 900);
    s.setHelm(0);
    until(s, () => { tryLaunch(); return false; }, 120);
    assert.notEqual(s.mob.boat.state, 'stowed', `${ship}: the boat is away`);
    assert.equal(s.mob.turn().kind, 'williamson', `${ship}: ${s.mob.turn().label}`);
  }
});

test('man overboard: the rudder row counts the first order for the person, not one already on or the autopilot\'s', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 8 * KN, engine: 0.5, rudder: 20, helm: 20, telegraph: 3, spec: { L: 200, B: 32 } };
  let mode = 'auto';
  const m = createMob({ seed: 1, own, steerMode: () => mode });
  m.start({ side: -1, time: 0 });
  m.step(1, 1, {});
  assert.equal(m.firstRudder, null, 'the autopilot\'s 20° is not an order');
  mode = 'hand'; m.step(1, 2, {});
  assert.equal(m.firstRudder, null, 'taking hand steering keeps what was on');
  own.helm = -35; m.step(1, 3, {});
  assert.deepEqual(m.firstRudder, { t: 3, side: -1 });
  const h = { ...own, helm: 25, rudder: 25 };
  const m2 = createMob({ seed: 1, own: h });
  m2.start({ side: -1, time: 0 });
  m2.step(1, 1, {});
  assert.equal(m2.firstRudder, null, '25° on at the report is not an order');
  // Easing 25° away from the person through 20° to midships, then on round to port: the port order counts.
  for (const [i, deg] of [20, 15, 10, 5, 0, -5, -10, -15, -20, -25].entries()) { h.helm = deg; h.rudder = deg; m2.step(1, 2 + i, {}); }
  assert.deepEqual(m2.firstRudder, { t: 10, side: -1 }, 'easing the helm is not an order to the old side');
});

test('man overboard: hard over from the autopilot is the first rudder order', () => {
  const s = drill();
  const side = s.mob.side;
  s.steering.setMode('auto');
  run(s, 3);
  assert.equal(s.mob.firstRudder, null, 'the autopilot holding her course');
  const t = s.time - s.mob.reportAt;
  s.setHelm(side * 35);
  run(s, 1);
  assert.equal(s.mob.firstRudder?.side, side, 'the order that takes over from the autopilot');
  assert.ok(Math.abs(s.mob.firstRudder.t - t) <= 0.5, `${s.mob.firstRudder.t} s`);
});

test('man overboard: an Anderson turn in a session, checked with the helm the other way', () => {
  const s = drill(5);
  const side = s.mob.side, h0 = s.mob.h0;
  const d = () => side * delta(h0, s.own.heading);
  let c = 0, prev = s.own.heading;
  const swung = () => { c += delta(prev, s.own.heading); prev = s.own.heading; return side * c; };
  s.setHelm(side * 35);
  assert.ok(until(s, () => swung() >= 250, 1200), `swung ${d()}`);
  s.setHelm(0); s.setTelegraph(0);
  run(s, 30);
  s.setHelm(-side * 15);
  run(s, 20);
  s.setHelm(0);
  run(s, 60);
  const turn = s.mob.turn();
  assert.equal(turn.kind, 'anderson', turn.label);
});

test('man overboard: she launches only inside 5 kn ahead or astern, and the boat holds on the falls if she gathers way', () => {
  const s = drill();
  williamson(s);
  s.setTelegraph(0);
  assert.ok(until(s, () => s.sensors().stw <= MOB_GUIDE.launchMaxKn, 1800));
  assert.match(s.mob.launchBlocked(-5.5), /Too fast to launch: 5\.5 kn/);
  assert.equal(s.mob.launch(s.time, s.sensors().stw), null);
  // Rung ahead full after the order: the boat does not go in the water at 8 kn.
  s.setTelegraph(4);
  assert.ok(until(s, () => s.sensors().stw > MOB_GUIDE.launchMaxKn + 1, 900));
  run(s, Math.max(0, s.mob.boat.launchAt - s.time) + 5);
  assert.equal(s.mob.boat.state, 'lowering');
  assert.match(s.mob.status(s.time), /holding on the falls/);
  s.setTelegraph(0);
  assert.ok(until(s, () => s.mob.boat.state === 'out', 1800), 'in the water once the way is off');
});

test('man overboard: the boat comes back alongside a ship still making 4 kn', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 4 * KN, engine: 0.2, rudder: 0, spec: { L: 200, B: 32 } };
  const m = createMob({ seed: 1, own });
  m.start({ side: 1, time: 0 });
  m.person.e = 300; m.person.n = -400;
  assert.equal(m.launch(0, 4), null);
  let t = 0, r = null;
  while (!r && t < MOB_GUIDE.giveUpS) {
    t += 1; own.n += own.speed;
    r = m.step(1, t, {});
  }
  assert.equal(m.state, 'recovered', m.status(t));
  // Faster than the boat, it cannot: the status says so.
  const fast = { ...own, speed: 7 * KN };
  const m2 = createMob({ seed: 1, own: fast });
  m2.start({ side: 1, time: 0 });
  m2.boat.state = 'returning'; m2.person.inBoat = true; m2.boat.e = 200; m2.boat.n = -300;
  assert.match(m2.status(10), /faster than the boat \(6 kn\), take the way off/);
  // Between 5 and 6 kn it still closes: the distance, and slow down.
  const m3 = createMob({ seed: 1, own: { ...own, speed: 5.5 * KN } });
  m3.start({ side: 1, time: 0 });
  m3.boat.state = 'returning'; m3.person.inBoat = true; m3.boat.e = 200; m3.boat.n = -300;
  assert.match(m3.status(10), /m to go; slow down for the boat\./);
});

test('man overboard: the lifebuoy drifts on after the person is picked up; a run over with the person in the water fails the recovery', () => {
  const own = { e: 0, n: 0, heading: 0, speed: 0, engine: 0, rudder: 0, spec: { L: 200, B: 32 } };
  const m = createMob({ seed: 1, own });
  m.start({ side: 1, time: 0 });
  m.person.inBoat = true; m.boat.state = 'returning'; m.boat.e = 400; m.boat.n = 400;
  const b0 = { ...m.lifebuoy };
  for (let t = 1; t <= 30; t++) m.step(1, t, { current: () => [KN, 0] });
  near(m.lifebuoy.e - b0.e, 30 * KN, 1e-6);
  const m2 = createMob({ seed: 1, own });
  m2.start({ side: 1, time: 0 });
  const rows = Object.fromEntries(mobRows(m2, { over: true }).map((r) => [r.id, r]));
  assert.equal(rows['mob-recovered'].pass, false);
  assert.match(rows['mob-recovered'].value, /when the run ended/);
  assert.equal(Object.fromEntries(mobRows(m2).map((r) => [r.id, r]))['mob-recovered'].pass, null);
  m2.person.inBoat = true;
  assert.match(Object.fromEntries(mobRows(m2, { over: true }).map((r) => [r.id, r]))['mob-recovered'].value, /In the rescue boat, not yet hoisted/);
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
  // Ready 5 minutes after the alarm (the most SOLAS III/14 allows), and a minute to lower.
  assert.ok(s.mob.boat.launchAt >= s.mob.reportAt + MOB_GUIDE.readyS - 1e-6);
  assert.ok(until(s, () => s.mob.boat.state === 'out', 900));
  assert.ok(until(s, () => s.mob.person.inBoat, 1800), s.mob.status(s.time));
  assert.ok(until(s, () => !!s.result, 1800), s.mob.status(s.time));
  assert.equal(s.mob.state, 'recovered');
  assert.equal(s.result.kind, 'success');
  assert.match(s.result.text, /person recovered/);
  assert.equal(s.result.passage, undefined);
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
  const way = coach.update({ ...base, time: 900, sensors: { telegraph: 3, stw: 7 }, mob: { state: 'overboard', side: -1, boat: { state: 'returning' } } });
  assert.equal(way.id, 'mob-boat-way');
});
