import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, loadArea } from '../js/areas/areas.js';
import { createSession, VISIBILITY } from '../js/sim.js';
import { KN, NM } from '../js/colreg/sim-core.js';
import {
  audibleNm, whistleBand, whistleHz, signalFor, timeline, signalLength, describe, sideWords, sectorOf, stopDistance,
  createVisibility, fogRows, FOG_GUIDE, RULE35, SIGNALS, BLAST_S
} from '../js/fog.js';
import { briefing, assess, createCoach } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const fictional = load('fictional');
// The open sea: no shore to run into on a long run.
const openSea = await loadArea('imazu');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };

/** A fog session with one ship only, placed relative to own ship: range (m), bearing relative to her head (deg). */
function alone(opts, place) {
  const s = createSession(openSea, { seed: 5, visibility: 'fog', ...opts });
  const t = s.traffic.ships[0];
  t.spec.L = Math.max(t.spec.L, 200);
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
  assert.equal(signalFor('underway', true, 10), null, 'under 12 m: Rule 35(i)');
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
  const s = createSession(fictional, { seed: 9, visibility: 'bank' });
  assert.equal(s.vis.restricted, false);
  assert.equal(s.vis.nm, VISIBILITY.clear.nm);
  const [a, b] = FOG_GUIDE.bankOnsetS;
  assert.ok(s.vis.onset >= a && s.vis.onset <= b, `onset ${s.vis.onset}`);
  assert.equal(createSession(fictional, { seed: 9, visibility: 'bank' }).vis.onset, s.vis.onset, 'the seed sets the onset');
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
  const s = createSession(fictional, { seed: 9, visibility: 'bank' });
  const b = briefing(s, { route: true });
  assert.equal(Object.fromEntries(b.conditions).Visibility, VISIBILITY.bank.brief);
  assert.ok(b.tasks.some((t) => /Fog is expected.*Rule 35.*Rule 6.*Rule 19/.test(t)));
  assert.ok(b.criteria.some((c) => /Rule 35/.test(c) && /Rule 19\(e\)/.test(c) && /exercise's guide/.test(c)));
  const clear = briefing(createSession(fictional, { seed: 9 }), { route: true });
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
  assert.ok(s.record.events.some((e) => /two prolonged blasts given while making way: Rule 35\(a\)/.test(e.text)));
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
  // In clear weather nobody sounds a fog signal.
  const clear = alone({ visibility: 'clear' }, { rel: 0, range: 0.5 * NM });
  run(clear.s, 300);
  assert.equal(clear.s.fog.heard.length, 0);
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
