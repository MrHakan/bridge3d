import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, loadArea } from '../js/areas/areas.js';
import { createSession, VISIBILITY, PRECIP, inRain } from '../js/sim.js';
import { KN, NM } from '../js/colreg/sim-core.js';
import {
  audibleNm, whistleBand, whistleHz, signalFor, timeline, signalLength, describe, sideWords, sectorOf, stopDistance,
  createVisibility, createFogLog, fogRows, forwardOfBeam, patternMarks, FOG_GUIDE, RULE35, SIGNALS, BLAST_S
} from '../js/fog.js';
import { briefing, assess, createCoach } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const strait = load('canakkale');
// The open sea: no shore to run into on a long run.
const openSea = await loadArea('imazu');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };

/** A fog session with one ship only, placed relative to own ship: range (m), bearing relative to her head (deg). */
function alone(opts, place) {
  const s = createSession(openSea, { seed: 5, visibility: 'fog', ...opts });
  const t = s.traffic.ships[0];
  t.spec = { ...t.spec, L: Math.max(t.spec.L, 200) };
  s.traffic.ships.length = 0;
  s.traffic.step = () => {};
  if (place) {
    const own = s.own, b = (own.heading + place.rel) * Math.PI / 180;
    Object.assign(t, { e: own.e + Math.sin(b) * place.range, n: own.n + Math.cos(b) * place.range, heading: place.heading ?? own.heading + 180, speed: (place.kn ?? 10) * KN, status: place.status ?? 'underway' });
    s.traffic.ships.push(t);
  }
  return { s, t };
}

test('Annex III: audibility and pitch by length; Rule 32 blast lengths', () => {
  assert.deepEqual([250, 200, 199, 75, 74, 20, 19].map(audibleNm), [2, 2, 1.5, 1.5, 1, 1, 0.5]);
  assert.deepEqual(whistleBand(200), [70, 200]);
  assert.deepEqual(whistleBand(100), [130, 350]);
  assert.deepEqual(whistleBand(50), [250, 700]);
  for (const L of [30, 120, 300]) for (const id of [0, 1, 7, 42]) {
    const [lo, hi] = whistleBand(L), hz = whistleHz(L, id);
    assert.ok(hz >= lo && hz <= hi, `${hz} Hz in ${lo}–${hi} for ${L} m`);
  }
  assert.equal(BLAST_S.short, 1);
  assert.ok(BLAST_S.prolonged >= 4 && BLAST_S.prolonged <= 6);
  assert.equal(RULE35.whistleS, 120);
});

test('Rule 35: the signal for each status, in time and in words', () => {
  assert.equal(signalFor('underway', true, 200), SIGNALS.way);
  assert.equal(signalFor('underway', false, 200), SIGNALS.stopped);
  for (const st of ['nuc', 'ram', 'cbd', 'sailing', 'fishing', 'trawling', 'towing']) assert.equal(signalFor(st, true, 40).pattern, 'PSS', st);
  assert.equal(signalFor('towed', true, 60).pattern, 'PSSS');
  assert.equal(signalFor('pilot', true, 20).pattern, 'PSSSS');
  assert.equal(signalFor('anchored', false, 80).pattern, 'B');
  assert.equal(signalFor('anchored', false, 150).pattern, 'BG');
  assert.equal(signalFor('moored', false, 150), null);
  assert.equal(signalFor('underway', true, 10), null, 'under 12 m: silent here (Rule 35(j), simplified)');
  // About 2 s between prolonged blasts (Rule 35(b)).
  const pp = timeline('PP');
  assert.equal(pp[1].at - (pp[0].at + pp[0].len), 2);
  assert.equal(signalLength('P'), BLAST_S.prolonged);
  assert.equal(describe('PSS'), 'one prolonged and two short blasts');
  assert.equal(describe('SSS'), 'three short blasts');
  assert.equal(sideWords(5), 'ahead');
  assert.equal(sideWords(-40), 'forward of the port beam');
  assert.equal(sideWords(95), 'abeam to starboard');
  assert.equal(sideWords(140), 'abaft the starboard beam');
  assert.equal(sideWords(-175), 'astern');
  assert.deepEqual([0, 22, 23, 90, 180, -90, -23].map((r) => sectorOf(r, 8)), [0, 0, 1, 2, 4, 6, 7]);
});

test('a fog bank: clear at the start, closing in after its onset, restricted under the guide', () => {
  const s = createSession(strait, { seed: 9, visibility: 'bank' });
  assert.equal(s.vis.restricted, false);
  assert.equal(s.vis.nm, VISIBILITY.clear.nm);
  const [a, b] = FOG_GUIDE.bankOnsetS;
  assert.ok(s.vis.onset >= a && s.vis.onset <= b, `onset ${s.vis.onset}`);
  assert.equal(createSession(strait, { seed: 9, visibility: 'bank' }).vis.onset, s.vis.onset, 'the seed sets the onset');
  run(s, s.vis.onset - 1);
  assert.equal(s.vis.nm, VISIBILITY.clear.nm, 'still clear just before the onset');
  run(s, FOG_GUIDE.bankCloseS / 4);
  assert.ok(s.vis.nm < VISIBILITY.clear.nm && s.vis.nm > VISIBILITY.fog.nm && s.vis.fogFar < VISIBILITY.clear.fogFar);
  run(s, FOG_GUIDE.bankCloseS);
  assert.equal(s.vis.restricted, true);
  assert.ok(Math.abs(s.vis.nm - VISIBILITY.fog.nm) < 1e-9 && Math.abs(s.vis.fogFar - VISIBILITY.fog.fogFar) < 1e-6);
  assert.equal(s.vis.label, VISIBILITY.fog.label);
  const note = s.record.events.find((e) => /Visibility closing in/.test(e.text));
  assert.ok(note && note.t > s.vis.onset && note.t < s.vis.onset + FOG_GUIDE.bankCloseS, 'the moment it closes in is in the record');
  // Fixed visibilities do not change.
  const v = createVisibility(VISIBILITY.haze);
  assert.equal(v.step(1e6), false);
  assert.equal(v.nm, VISIBILITY.haze.nm);
});

test('the briefing: fog expected, the fog signal task and criterion', () => {
  const s = createSession(strait, { seed: 9, visibility: 'bank' });
  const b = briefing(s, { route: true });
  assert.equal(Object.fromEntries(b.conditions).Visibility, VISIBILITY.bank.brief);
  assert.ok(b.tasks.some((t) => /Fog is expected.*Rule 35.*Rule 6.*Rule 19/.test(t)));
  assert.ok(b.criteria.some((c) => /Rule 35/.test(c) && /Rule 19\(e\)/.test(c) && /exercise's guide/.test(c)));
  const clear = briefing(createSession(strait, { seed: 9 }), { route: true });
  assert.ok(!clear.criteria.some((c) => /Rule 35/.test(c)));
});

test('Rule 35: the making-way programme every 100 s passes; no signal is overdue after 2 minutes', () => {
  const { s } = alone();
  s.setFogProgramme('way');
  run(s, 600);
  let row = fogRows(s.fog).find((r) => r.id === 'fog');
  assert.equal(row.pass, true, row.value);
  assert.ok(s.fog.maxGap <= FOG_GUIDE.programmeS + 0.5, `longest gap ${s.fog.maxGap}`);
  assert.ok(s.fog.ok >= 6);
  // Nothing sounded: overdue from 2 minutes in.
  const quiet = alone().s;
  run(quiet, 300);
  row = fogRows(quiet.fog).find((r) => r.id === 'fog');
  assert.equal(row.pass, false);
  assert.ok(Math.abs(row.at - RULE35.whistleS) <= 0.5, `overdue from ${row.at}`);
  assert.match(row.value, /overdue for 3 min/);
  assert.ok(assess(quiet, { encounters: [] }).some((r) => r.id === 'fog' && r.pass === false));
});

test('Rule 35: the stopped signal while making way is wrong; the whistle by hand counts, blasts close together are one signal', () => {
  const { s } = alone();
  assert.ok(s.own.speed > 1 * KN, 'she starts making way');
  s.setFogProgramme('stopped');
  run(s, 30);
  assert.equal(s.fog.wrong.length, 1);
  assert.equal(s.fog.wrong[0].pattern, 'PP');
  assert.ok(s.record.events.some((e) => /two prolonged blasts given while making way \(the exercise's guide: over 0\.5 kn\): Rule 35\(a\)/.test(e.text)));
  s.setFogProgramme('off');
  const m = alone().s;
  for (let k = 0; k < 4; k++) { m.whistle('P'); run(m, 110); }
  assert.equal(m.fog.ok, 4);
  assert.equal(fogRows(m.fog)[0].pass, true, fogRows(m.fog)[0].value);
  // Two blasts pressed together: one signal of two prolonged blasts (wrong while making way).
  m.whistle('P'); m.whistle('P');
  run(m, 20);
  assert.equal(m.fog.wrong.at(-1).pattern, 'PP');
  // Stopped: two prolonged blasts are right.
  const st = alone().s;
  st.setTelegraph(0);
  st.own.speed = 0;
  st.setFogProgramme('stopped');
  run(st, 5);
  assert.equal(st.fog.ok, 1);
  assert.equal(st.fog.wrong.length, 0);
});

test('signals heard: within the audibility range, from her side, on the sound reception sectors', () => {
  const { s, t } = alone({}, { rel: 0, range: 0.8 * NM, kn: 10 });
  run(s, FOG_GUIDE.trafficWhistleS[1] + 5);
  assert.ok(s.fog.heard.length >= 1, 'heard within one interval');
  const h = s.fog.heard[0];
  assert.equal(h.id, t.id);
  assert.equal(h.pattern, 'P');
  assert.equal(h.sector, 0);
  assert.ok(Math.abs(h.rel) < 5);
  assert.ok(s.record.events.some((e) => /Fog signal heard: one prolonged blast, ahead/.test(e.text)));
  assert.ok(s.fog.sounds.some((x) => !x.own && x.hz === h.hz), 'the page gets the sound to play');
  // Out of range: a 200 m ship is heard to 2 nm (Annex III), not at 2.5.
  const far = alone({}, { rel: 90, range: 2.5 * NM, kn: 10 });
  run(far.s, 300);
  assert.equal(far.s.fog.heard.length, 0);
  // In clear weather nobody sounds a fog signal (Rule 34's signals between vessels in sight are another matter: js/signals.js).
  const clear = alone({ visibility: 'clear' }, { rel: 0, range: 0.5 * NM });
  run(clear.s, 300);
  assert.equal(clear.s.fog.heard.filter((h) => !h.whistle).length, 0);
  assert.deepEqual(fogRows(clear.s.fog), []);
});

test('Rule 19(e): a fog signal forward of the beam with a risk of collision asks for her speed down', () => {
  // Head-on, 1 nm apart: a risk of collision.
  const late = alone({}, { rel: 0, range: 1 * NM, kn: 8 }).s;
  late.setTelegraph(4);
  run(late, FOG_GUIDE.trafficWhistleS[1] + FOG_GUIDE.minSpeedS + 5);
  const k = [...late.fog.cases.values()][0];
  assert.ok(k, 'a case opens');
  assert.equal(k.met, false);
  const row = fogRows(late.fog).find((r) => r.id === 'r19e');
  assert.equal(row.pass, false);
  assert.match(row.label, /Slow ahead or less within 3 min/);
  const ok = alone({}, { rel: 0, range: 1 * NM, kn: 8 }).s;
  ok.setTelegraph(4);
  while (!ok.fog.cases.size && ok.time < 300) ok.step();
  run(ok, 30);
  ok.setTelegraph(1);
  run(ok, 10);
  assert.equal([...ok.fog.cases.values()][0].met, true);
  assert.equal(fogRows(ok.fog).find((r) => r.id === 'r19e').pass, true);
  // Abaft the beam, or no risk of collision: no case.
  const astern = alone({}, { rel: 150, range: 0.6 * NM, kn: 4, heading: 0 }).s;
  run(astern, 300);
  assert.ok(astern.fog.heard.length >= 1);
  assert.equal(astern.fog.cases.size, 0);
  // Forward of the beam but drawing away (no risk of collision): no case either.
  const away = alone({}, { rel: 30, range: 1.2 * NM, kn: 20, heading: 0 });
  away.t.heading = away.s.own.heading;
  run(away.s, FOG_GUIDE.trafficWhistleS[1] + 5);
  assert.ok(away.s.fog.heard.length >= 1, 'heard');
  assert.equal(away.s.fog.cases.size, 0);
});

test('safe speed for information: the stopping distance against the visibility', () => {
  const { s } = alone();
  s.setTelegraph(4);
  run(s, 400);
  const fast = stopDistance(s.own);
  s.setTelegraph(1);
  run(s, 600);
  const slow = stopDistance(s.own);
  assert.ok(fast > slow * 2, `full ${fast.toFixed(0)} m against dead slow ${slow.toFixed(0)} m`);
  assert.equal(stopDistance({ ...s.own, speed: 0 }), 0);
  const row = fogRows(s.fog).find((r) => r.id === 'safespeed');
  assert.equal(row.pass, null);
  assert.match(row.value, /Stopping distance over the visibility for/);
  assert.ok(row.at > 0);
});

test('coaching: the fog signal hint names the key; a signal heard forward of the beam brings the Rule 19(e) hint', () => {
  const { s } = alone({}, { rel: 10, range: 0.9 * NM, kn: 8 });
  const coach = createCoach();
  const base = { sensors: s.sensors(), alerts: [], options: s.options, vis: s.vis, ttCount: 1, ukc: null, fog: s.fog };
  assert.equal(coach.update({ ...base, time: 5 }).id, 'start');
  const h = coach.update({ ...base, time: 30, keyFor: () => 'F9' });
  assert.equal(h.id, 'restricted');
  assert.match(h.text, /F9 sets the programme/);
  assert.equal(coach.update({ ...base, time: 31 }), null);
  run(s, FOG_GUIDE.trafficWhistleS[1] + 5);
  assert.equal(coach.update({ ...base, time: s.time }).id, 'heard-forward');
});

/** The fog log on its own: own ship at the origin heading north at `kn`, nobody about. */
function bareLog(kn = 10, restricted = true) {
  const record = { events: [], event(t, kind, text) { this.events.push({ t, kind, text }); } };
  const log = createFogLog({ record });
  const own = alone().s.own;
  Object.assign(own, { e: 0, n: 0, heading: 0, speed: kn * KN });
  let time = 0;
  const to = (t) => { while (time < t - 1e-9) { time += 0.25; log.step(0.25, { time, own, ships: [], restricted, visM: 500, riskCpa: 1000 }); } };
  return { log, own, to, record, get time() { return time; } };
}

test('the bell and gong carry the guide\'s range, not the whistle\'s', () => {
  const still = (s) => { s.setTelegraph(0); s.own.speed = 0; };
  const far = alone({}, { rel: 0, range: 0.6 * NM, kn: 0, status: 'anchored' });
  still(far.s);
  run(far.s, FOG_GUIDE.trafficBellS[1] * 3);
  assert.equal(far.s.fog.heard.length, 0, 'a bell 0.6 nm off is not heard');
  const near = alone({}, { rel: 0, range: 0.3 * NM, kn: 0, status: 'anchored' });
  still(near.s);
  run(near.s, FOG_GUIDE.trafficBellS[1] * 3);
  assert.ok(near.s.fog.heard.length >= 1 && near.s.fog.heard[0].pattern === 'BG', 'heard at 0.3 nm');
});

test('short blasts alone are Rule 34 signals: recorded, not judged as fog signals', () => {
  const { s } = alone();
  s.whistle('S');
  run(s, 10);
  s.whistle('S'); s.whistle('S');
  run(s, 10);
  assert.equal(s.fog.wrong.length, 0);
  assert.ok(s.record.events.some((e) => /one short blast \(Rule 34\(a\): I am altering my course to starboard; a Rule 34 signal/.test(e.text)));
  assert.ok(s.record.events.some((e) => /two short blasts \(Rule 34\(a\): I am altering my course to port; a Rule 34 signal/.test(e.text)));
});

test('forward of the beam: one test for the words and for Rule 19(e)', () => {
  assert.equal(forwardOfBeam(89.9), true);
  assert.equal(forwardOfBeam(-89.9), true);
  assert.equal(forwardOfBeam(90), false);
  assert.equal(sideWords(85), 'forward of the starboard beam', 'what can open a Rule 19(e) case says forward');
  assert.equal(sideWords(90), 'abeam to starboard');
  assert.equal(sideWords(-85, true), 'Fwd of port beam');
  assert.equal(patternMarks('PSS'), '▬ • •');
  // A ship at 85° on a collision course opens a case; the record says forward of the beam.
  // On a collision course the bearing holds: her velocity is own ship's plus one straight at her.
  const { s, t } = alone({}, { rel: 85, range: 0.8 * NM, kn: 10, heading: 270 });
  const vo = s.own.speed, b = (s.own.heading + 85) * Math.PI / 180;
  const vh = [Math.sin(s.own.heading * Math.PI / 180) * vo - Math.sin(b) * vo, Math.cos(s.own.heading * Math.PI / 180) * vo - Math.cos(b) * vo];
  t.speed = Math.hypot(vh[0], vh[1]);
  t.heading = (Math.atan2(vh[0], vh[1]) * 180 / Math.PI + 360) % 360;
  run(s, FOG_GUIDE.trafficWhistleS[1] + 5);
  assert.equal(s.fog.cases.size, 1, 'a Rule 19(e) case');
  assert.ok(s.record.events.some((e) => /Fog signal heard: .*forward of the starboard beam/.test(e.text)));
});

test('making way with a gap between the speeds, and either signal right just after it changes', () => {
  const b = bareLog(0.35);
  b.to(1);
  assert.equal(b.log.makingWay, false, '0.35 kn from the start: not yet making way');
  b.own.speed = 0.6 * KN; b.to(2);
  assert.equal(b.log.makingWay, true);
  b.own.speed = 0.1 * KN; b.to(3);
  assert.equal(b.log.makingWay, true, 'still making way above the stopped figure');
  b.own.speed = 0.04 * KN; b.to(4);
  assert.equal(b.log.makingWay, false, 'stopped under 0.05 kn, where the STW readout shows 0.0');
  const flip = b.log.flipAt;
  assert.ok(flip > 3 && flip <= 4);
  // One prolonged blast 60 s after she stopped: either signal is still right.
  b.to(flip + 60);
  b.log.whistle('P', b.time);
  b.to(flip + 75);
  assert.equal(b.log.wrong.length, 0);
  assert.equal(b.log.ok, 1);
  // After the grace, one prolonged blast while stopped is wrong, and the note names the guide.
  b.to(flip + FOG_GUIDE.switchGraceS + 30);
  b.log.whistle('P', b.time);
  b.to(flip + FOG_GUIDE.switchGraceS + 45);
  assert.equal(b.log.wrong.length, 1);
});

test('stopping from speed: either signal is right while the STW still reads between the two figures', () => {
  // Way coming off slowly: 0.4 kn down to about 0.09 kn over 10 minutes, never under the stopped figure.
  const b = bareLog(0.6);
  b.to(1);
  assert.equal(b.log.makingWay, true);
  for (let t = 2; t <= 600; t += 60) {
    b.own.speed = Math.max(0.06, 0.4 - (0.34 * t) / 600) * KN;
    b.to(t);
    b.log.whistle('P', b.time); b.log.whistle('P', b.time);
    b.to(t + 30);
  }
  assert.equal(b.log.makingWay, true, 'not yet stopped at 0.09 kn');
  assert.equal(b.log.wrong.length, 0, 'two prolonged blasts while the way comes off are right');
  assert.equal(b.log.ok, 10);
  // Over 0.5 kn: making way, and two prolonged blasts are wrong once the grace has run out.
  b.own.speed = 3 * KN;
  b.to(700);
  b.log.whistle('P', b.time); b.log.whistle('P', b.time);
  b.to(720);
  assert.equal(b.log.wrong.length, 1);
  assert.equal(fogRows(b.log)[0].pass, false);
  assert.match(fogRows(b.log)[0].label, /Rule 35, at most 2 min apart, at anchor 1 min; guide: making way over 0\.5 kn, stopped under 0\.05 kn, either between and 2 min after a change/);
});

test('just brought up: the signal under way is still right, Rule 35(c)\'s is not (no own ship is restricted)', () => {
  const b = bareLog(0);
  b.to(1);
  b.own.status = 'anchored';
  b.to(5);
  b.log.whistle('P', b.time); b.log.whistle('P', b.time);
  b.to(40);
  assert.equal(b.log.wrong.length, 0, 'two prolonged blasts a moment after she brought up');
  assert.equal(b.log.ok, 1);
  b.log.whistle('P', b.time); b.log.whistle('S', b.time); b.log.whistle('S', b.time);
  b.to(80);
  assert.ok(b.time - b.log.anchorFlipAt < FOG_GUIDE.switchGraceS, 'still in the grace');
  assert.equal(b.log.wrong.length, 1, 'one prolonged and two short: not hers');
});

test('a speed the STW readout shows as 0.5 kn is not making way: either signal is right there', () => {
  // 0.54 kn reads 0.5, the guide's making-way figure is over 0.5 kn.
  const b = bareLog(0.54);
  b.to(1);
  assert.equal(b.log.makingWay, false);
  assert.equal(b.log.between, true);
  b.log.whistle('P', b.time); b.log.whistle('P', b.time);
  b.to(40);
  b.log.whistle('P', b.time);
  b.to(80);
  assert.equal(b.log.wrong.length, 0, 'both signals right at a reading of 0.5 kn');
  // 0.56 kn reads 0.6: making way.
  const c = bareLog(0.56);
  c.to(1);
  assert.equal(c.log.makingWay, true);
});

test('four short blasts are neither a Rule 34 signal nor a fog signal: recorded, not judged', () => {
  const b = bareLog(8);
  b.to(1);
  for (let k = 0; k < 4; k++) { b.log.whistle('S', b.time); b.to(b.time + 1.5); }
  b.to(30);
  assert.equal(b.log.wrong.length, 0);
  assert.ok(b.record.events.some((e) => /four short blasts \(not a Rule 34 signal or a fog signal; not judged\)/.test(e.text)), JSON.stringify(b.record.events));
});

test('Rule 34 signals are recorded with their meaning, not judged; other patterns are judged in the order sounded', () => {
  const cases = [['S', /Rule 34\(a\): I am altering my course to starboard/], ['SSS', /astern propulsion/], ['SSSSS', /Rule 34\(d\)/],
    ['PPS', /two prolonged blasts and one short blast \(Rule 34\(c\)\(i\): I intend to overtake you on your starboard side/],
    ['PPSS', /on your port side/], ['PSPS', /one prolonged blast, one short blast, one prolonged blast and one short blast \(Rule 34\(c\)\(ii\)/]];
  for (const [pattern, words] of cases) {
    const b = bareLog(10);
    b.to(10);
    for (const k of pattern) b.log.whistle(k, b.time);
    b.to(60);
    assert.equal(b.log.wrong.length, 0, pattern);
    assert.equal(b.log.ok, 0, pattern);
    assert.ok(b.record.events.some((e) => words.test(e.text) && /not a fog signal/.test(e.text)), `${pattern}: ${b.record.events.map((e) => e.text).join(' | ')}`);
  }
  // A short blast then a prolonged one is no Rule 34 signal: judged, and wrong, in the order sounded.
  const sp = bareLog(10);
  sp.to(10);
  sp.log.whistle('S', sp.time); sp.log.whistle('P', sp.time);
  sp.to(60);
  assert.equal(sp.log.wrong.length, 1);
  assert.equal(describe('SP'), 'one short blast and one prolonged blast');
  assert.equal(describe('PSS'), 'one prolonged and two short blasts');
});

test('a Rule 19(e) case still within its time at the end is neither passed nor failed', () => {
  const { s, t } = alone({}, { rel: 0, range: 0.8 * NM, kn: 10, heading: 180 });
  run(s, FOG_GUIDE.trafficWhistleS[1] + 5);
  assert.equal(s.fog.cases.size, 1);
  const row = fogRows(s.fog).find((r) => r.id === 'r19e');
  assert.equal(row.pass, null);
  assert.match(row.value, /1 still within the time/);
  assert.ok(t);
});

test('a hand signal begun inside the 2 minutes is not overdue while it sounds; one begun after is', () => {
  const b = bareLog(10);
  b.to(115);
  b.log.whistle('P', b.time);
  b.to(135);
  assert.equal(b.log.overdueS, 0, 'begun at 115 s: on time');
  assert.ok(Math.abs(b.log.maxGap - 115) < 0.5, `longest gap ${b.log.maxGap}`);
  assert.ok(b.log.gap < 21, 'the gap runs from the first blast');
  const late = bareLog(10);
  late.to(125);
  late.log.whistle('P', late.time);
  late.to(145);
  assert.ok(Math.abs(late.log.overdueS - 5) < 0.5, `overdue ${late.log.overdueS}`);
  // A wrong signal does not stop the gap: the time held aside counts.
  const wrong = bareLog(10);
  wrong.to(115);
  wrong.log.whistle('P', wrong.time); wrong.log.whistle('P', wrong.time);
  wrong.to(140);
  assert.equal(wrong.log.wrong.length, 1);
  assert.ok(wrong.log.overdueS > 15, `overdue ${wrong.log.overdueS}`);
});

test('blasts pressed together sound one after the other, with the usual pause between', () => {
  const b = bareLog(0);
  b.to(1);
  b.log.whistle('P', b.time); b.log.whistle('P', b.time); b.log.whistle('S', b.time);
  const [p1, p2, s1] = b.log.blasts;
  assert.equal(p2.t - (p1.t + p1.len), 2);
  assert.equal(s1.t - (p2.t + p2.len), 2);
});

test('after the result the fog programme stays as it was', () => {
  const { s } = alone();
  s.result = { kind: 'collision', text: 'test', time: s.time };
  s.setFogProgramme('way');
  s.whistle('P');
  assert.equal(s.fog.programme, 'off');
  assert.equal(s.fog.blasts.length, 0);
});

test('rain closes the visibility in: heavy rain restricts it; a thicker fog keeps its own', () => {
  const s = (visibility, precip) => createSession(strait, { seed: 3, density: 'light', visibility, precip });
  const dry = s('clear', 'none');
  assert.equal(dry.vis.nm, VISIBILITY.clear.nm);
  assert.deepEqual([dry.weather.rain, dry.weather.label], [0, 'None']);
  const rain = s('clear', 'rain');
  assert.deepEqual([rain.vis.nm, rain.vis.restricted, rain.weather.rain], [PRECIP.rain.nm, false, 0.5]);
  assert.equal(rain.vis.label, PRECIP.rain.label);
  const heavy = s('clear', 'heavy');
  assert.deepEqual([heavy.vis.nm, heavy.vis.restricted, heavy.weather.rain, heavy.weather.label], [PRECIP.heavy.nm, true, 1, 'Heavy rain']);
  assert.ok(heavy.vis.fogFar < rain.vis.fogFar && rain.vis.fogFar < dry.vis.fogFar);
  // Fog is thicker than any rain: it keeps its own figures.
  assert.equal(s('fog', 'heavy').vis.nm, VISIBILITY.fog.nm);
  assert.equal(inRain(VISIBILITY.fog, PRECIP.heavy), VISIBILITY.fog);
  // A fog bank in rain: the rain's visibility at first, then the fog closes in.
  const bank = s('bank', 'rain');
  assert.ok(Math.abs(bank.vis.nm - PRECIP.rain.nm) < 1e-9);
  assert.match(bank.vis.label, /Rain.*fog expected/);
  bank.vis.step(bank.vis.onset + FOG_GUIDE.bankCloseS + 10);
  assert.ok(Math.abs(bank.vis.nm - VISIBILITY.fog.nm) < 1e-9);
  // The briefing names the rain.
  assert.equal(Object.fromEntries(briefing(heavy, { daylight: 'day' }).conditions).Rain, 'Heavy rain');
  // An unknown choice is no rain.
  assert.equal(s('clear', 'hail').weather.rain, 0);
});

test('a change of weather in the run: setWeather restricts the visibility, roughens the sea and is logged', () => {
  const s = createSession(strait, { seed: 3, density: 'light', visibility: 'clear', sea: 'calm' });
  for (let i = 0; i < 40; i++) s.step();
  assert.equal(s.setWeather({ precip: 'heavy', sea: 'rough' }), true);
  assert.deepEqual([s.vis.nm, s.vis.restricted, s.weather.rain, s.weather.rev], [PRECIP.heavy.nm, true, 1, 1]);
  assert.deepEqual([s.sea.windKn, s.own.env.windKn, s.options.sea], [28, 28, 'rough']);
  assert.match(s.record.events.at(-1).text, /Weather changed: Heavy rain.*sea rough; heavy rain\.$/);
  // A fog bank set in the run closes in from now, not from the start.
  const t0 = s.time;
  assert.equal(s.setWeather({ visibility: 'bank', precip: 'none' }), true);
  assert.ok(s.vis.onset >= t0 + FOG_GUIDE.bankOnsetS[0], `onset ${s.vis.onset} after ${t0}`);
  assert.equal(s.vis.restricted, false);
  // An unknown id changes nothing.
  assert.equal(s.setWeather({ sea: 'hurricane' }), false);
  assert.deepEqual([s.sea.windKn, s.weather.rev], [28, 2]);
});

test('setWeather: a change of sea or rain keeps a closed fog bank where it is', () => {
  const s = createSession(openSea, { seed: 3, density: 'light', visibility: 'bank' });
  s.traffic.ships.length = 0;
  const end = s.time + 1800;
  while (!s.vis.restricted && s.time < end) s.step();
  assert.equal(s.vis.restricted, true, 'the bank closes in');
  const nm = s.vis.nm, onset = s.vis.onset;
  assert.equal(s.setWeather({ sea: 'rough' }), true);
  assert.deepEqual([s.vis.restricted, Math.round(s.vis.nm * 100), s.vis.onset], [true, Math.round(nm * 100), onset], JSON.stringify({ nm, onset, now: s.vis.nm, o2: s.vis.onset, t: s.time }));
  assert.equal(s.setWeather({ precip: 'rain' }), true);
  assert.equal(s.vis.restricted, true);
  assert.ok(s.vis.nm <= nm + 1e-9, `${s.vis.nm} nm in rain, ${nm} nm before`);
  for (let i = 0; i < 20; i++) s.step();
  assert.equal(s.vis.restricted, true);
});

test('setWeather: unknown set-up ids fall back at the start, nothing changes after the result or is logged in familiarisation', () => {
  const s = createSession(strait, { seed: 3, density: 'light', visibility: 'foggy', sea: 'storm', precip: 'snow' });
  assert.deepEqual([s.options.visibility, s.options.sea, s.weather.precip], ['clear', 'moderate', 'none']);
  assert.equal(s.setWeather({ sea: 'rough' }), true);
  s.result = { kind: 'collision', text: 'test' };
  assert.equal(s.setWeather({ precip: 'heavy' }), false);
  assert.equal(s.weather.precip, 'none');
  const f = createSession(strait, { seed: 3, density: 'light', familiarise: true });
  const n = f.record.events.length;
  assert.equal(f.setWeather({ precip: 'rain' }), true);
  assert.equal(f.record.events.length, n);
});

test('in rain a ship beyond the visibility is not in sight: Rule 19, while the same case dry is a crossing', () => {
  const rule = (precip) => {
    const s = createSession(openSea, { seed: 7, drill: 2, precip, density: 'light' });
    const end = s.time + 900;
    while (!s.encounters.list.length && s.time < end && !s.result) s.step();
    return s.encounters.list[0]?.rule ?? 'none';
  };
  assert.match(rule('rain'), /Rule 19/);
  assert.doesNotMatch(rule('none'), /Rule 19/);
  // Rain of 3 nm is not restricted visibility: no fog log, and the briefing says how Rule 19 applies.
  const s = createSession(openSea, { seed: 7, drill: 2, precip: 'rain', density: 'light' });
  for (let i = 0; i < 2400 && !s.result; i++) s.step();
  assert.deepEqual([s.fog.restrictedS, fogRows(s.fog).length], [0, 0]);
  assert.ok(briefing(s).tasks.some((t) => /Rain: a ship beyond about 3 nm is not in sight.*Rule 19.*No fog signals/.test(t)));
});

test('setWeather: rain during a bank\'s approach caps it at the rain, and taken off gives the bank back; the same visibility named again keeps the bank', () => {
  const closeTo = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
  const s = createSession(openSea, { seed: 3, density: 'light', visibility: 'bank' });
  s.traffic.ships.length = 0;
  while (!(s.vis.restricted && s.vis.nm < 2.5) && s.time < 1800) s.step();
  const nm = s.vis.nm, onset = s.vis.onset;
  assert.ok(nm > PRECIP.rain.nm * 0.5 && !s.vis.closed, `closing at ${nm} nm`);
  s.setWeather({ precip: 'rain' });
  closeTo(s.vis.nm, Math.min(nm, PRECIP.rain.nm), 1e-9);
  s.setWeather({ precip: 'heavy' });
  closeTo(s.vis.nm, Math.min(nm, PRECIP.heavy.nm), 1e-9);
  assert.equal(s.vis.label, PRECIP.heavy.label);
  s.setWeather({ precip: 'none' });
  closeTo(s.vis.nm, nm, 1e-9);
  s.setWeather({ visibility: 'bank', sea: 'calm', precip: 'none' });
  assert.deepEqual([s.vis.onset, s.vis.restricted], [onset, true]);
  for (let i = 0; i < 2400 && !s.vis.closed; i++) s.step();
  assert.equal(s.vis.closed, true);
  s.setWeather({ precip: 'rain' });
  closeTo(s.vis.nm, VISIBILITY.fog.nm, 1e-9);   // a closed bank thicker than the rain keeps its own
  s.setWeather({ precip: 'none' });
  closeTo(s.vis.nm, VISIBILITY.fog.nm, 1e-9);
});

test('weather ids: prototype keys are unknown ids', () => {
  const s = createSession(strait, { seed: 3, density: 'light', visibility: 'constructor', sea: 'toString', precip: '__proto__' });
  assert.deepEqual([s.options.visibility, s.options.sea, s.weather.precip], ['clear', 'moderate', 'none']);
  for (const patch of [{ visibility: 'constructor' }, { sea: 'constructor' }, { precip: 'toString' }]) assert.equal(s.setWeather(patch), false);
  assert.deepEqual([s.options.sea, s.weather.rev], ['moderate', 0]);
});
