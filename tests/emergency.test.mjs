import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlooding, floodRate, heel, loadingCondition } from '../js/keel.js';

import { createEmergency, emergencyRows, GENERAL_ALARM } from '../js/emergency.js';
import { createDsc } from '../js/gmdss/dsc.js';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';

const loaded = () => loadingCondition({ type: 'container', L: 220, B: 30.8, D: 18, T: 9.9 });
const near = (got, want) => assert.ok(Math.abs(got - want) < 0.00001, `${got} against ${want}`);

test('the contact forward: flow through the hole, added weight, free surface, list and trim', () => {
  const c = loaded(), f = createFlooding(c);
  // Loaded container ship in salt water. A = .00006 × 220 × 30.8 = .40656 m².
  // At L/4 forward: head = 9.90 − .22/4 − 1.98 = 7.865 m; Q = .60 A √(19.62 h).
  near(f.rate, 3.0302242);
  near(floodRate(0.1, 5), 0.59427266);
  near(floodRate(0.2, 5), 2 * floodRate(0.1, 5));
  assert.equal(floodRate(1, -1), 0);
  // One 26.4 × 6.16 m wing space sounded at 3 m: 487.872 m³ or 500.0688 t,
  // V = 43603.56 + 487.872. Sinkage = 487.872 / (.78 × 220 × 30.8) = .092308 m.
  // KB = (43603.56 × 5.5 + 487.872 × 9.946154) / V. BM = 7.831329 × 43603.56 / V.
  // KG = (43603.56 × 11.16 + 487.872 × (.99 + 1.5)) / V. Free surface i = 26.4 × 6.16³ / 12
  // = 514.23877 m⁴. FSC = (.15 × 43603.56 + i) / V. GM = KB + BM − KG − FSC.
  f.load(3, 0);
  near(c.disp, 45193.7178); near(c.mean, 9.9923077);
  near(c.kb, 5.549197); near(c.bm, 7.744675); near(c.kg, 11.064066);
  near(c.fsc, 0.160003); near(c.gmFluid, 2.069802);
  // tan φ = 487.872 × 10.78 / (V × 2.069802). GML = KB − KG +
  // (.78 × 30.8 × 220³ − 6.16 × 26.4³) / (12 V) = 477.75024 m.
  // Trim = .22 − 220 × 487.872 × 55 / (V × GML); drafts = mean ∓ trim / 2.
  near(heel(c, { heading: 0, speed: 0 }).total, 3.298254);
  near(c.trim, -0.060244); near(c.fwd, 10.02243); near(c.aft, 9.962186);
  f.load(3, 0);
  near(c.disp, 45193.7178); // Always from the intact condition, not the last sounding.
});

function drill(mode) {
  const own = { telegraph: 3, engine: 0.6 }, keel = loaded();
  const dsc = createDsc({ areaId: 'istanbul', at: { lat: 41, lon: 29 }, clock: () => d.time });
  const d = createEmergency(mode, { own, keel, dsc });
  const wait = (s) => { for (let i = 0; i < s * 4; i++) d.step(0.25); };
  const give = (...orders) => { for (const id of orders) assert.equal(d.act(id), true, id); };
  return { d, own, keel, dsc, wait, give };
}

test('fire: patrol, the general alarm, reports back, the head count and the two CO₂ controls', () => {
  const { d, own, wait, give, dsc } = drill('fire');
  assert.equal(GENERAL_ALARM, 'SSSSSSSP');
  assert.equal(d.act('alarm'), false);
  wait(5); give('ack', 'master', 'patrol');
  wait(7); assert.equal(d.at.confirmed, undefined);
  wait(1); assert.equal(d.at.confirmed, 13);
  give('alarm', 'muster', 'fans', 'dampers', 'pump');
  dsc.sendDistress('fire'); dsc.transmit('MAYDAY MAYDAY MAYDAY');
  wait(20); assert.ok(d.count > 0 && d.count < d.aboard);
  give('stop'); assert.equal(d.alarmOn, false);
  give('alarm'); assert.equal(d.alarmOn, true);
  assert.equal(d.at.alarm, 13, 'repeating the alarm does not change the first order');
  assert.equal(d.act('count'), false);
  assert.equal(d.act('release'), false);
  give('isolate'); assert.equal(own.engine, 0);
  wait(30); assert.equal(d.count, d.aboard);
  assert.equal(d.act('arm'), false, 'not counted');
  give('count'); assert.equal(d.act('arm'), false, 'doors open');
  give('doors', 'arm'); assert.equal(d.act('release'), false, 'warning still sounding');
  wait(20); give('release'); assert.equal(d.act('release'), false);
  assert.equal(d.at.release, 83);
  for (const r of emergencyRows(d, { over: true })) assert.equal(r.pass, true, r.label);
});

test('flooding: isolate, sound, report urgency, make the patch fast, then transfer', () => {
  const { d, wait, give, dsc, keel } = drill('flooding');
  wait(10); give('ack', 'master', 'alarm', 'muster', 'close', 'sound');
  const trapped = d.flood.next;
  assert.ok(trapped > 0); assert.equal(d.act('transfer'), false);
  wait(12); assert.equal(d.flood.next, trapped); assert.ok(d.flood.forward > trapped);
  dsc.call({ category: 'urgency' }); give('patch');
  wait(60); give('count'); assert.equal(d.flood.rate, 0);
  const weight = keel.disp;
  assert.ok(d.flood.list > 1); give('transfer'); wait(60);
  near(d.flood.list, 0); near(keel.disp, weight);
  for (const r of emergencyRows(d, { over: true })) assert.equal(r.pass, true, r.label);
});

test('ballast runs out after two minutes with water still aboard', () => {
  const { d, wait, give } = drill('flooding');
  wait(6); give('alarm', 'master', 'muster', 'close', 'sound');
  wait(500); give('patch'); wait(60); give('transfer'); wait(120);
  assert.equal(d.moving, false);
  assert.ok(d.flood.list > 0);
  assert.equal(d.flood.shifted, d.flood.reserve);
  assert.equal(emergencyRows(d).find((r) => r.id === 'em-balance').pass, true);
});

test('debrief: late doors, no master, premature urgency and a distress alert with the wrong nature', () => {
  const { d, wait, give, dsc } = drill('flooding');
  wait(6); dsc.call({ category: 'urgency' });
  assert.equal(emergencyRows(d).find((r) => r.id === 'em-radio').pass, false);
  wait(70); give('close'); dsc.sendDistress('fire');
  assert.ok(d.at.distress);
  const rows = emergencyRows(d, { over: true });
  for (const id of ['close', 'master', 'radio']) assert.equal(rows.find((r) => r.id === `em-${id}`).pass, false);
  assert.equal(rows.find((r) => r.id === 'em-close').at, 76);
  assert.deepEqual(emergencyRows(createEmergency('off')), []);
});

test('on the bridge: a single panel, live draughts and UKC, independent faults and real DSC traffic', () => {
  const chart = JSON.parse(readFileSync(new URL('../data/areas/istanbul.json', import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  const area = makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
  const run = (opts) => createSession(area, { seed: 9, emergency: 'flooding', ...opts });
  for (const other of [
    { identify: 'on' }, { familiarise: true }, { compass: 'sun' }, { signals: 'drill' }, { pindex: 'drill' },
    { steer: 'test' }, { heli: 'drill' }, { trials: 'on' }, { celestial: 'sun' }, { emsteer: 'drill' }, { handover: 'on' }
  ]) assert.equal(run(other).emergency.on, false, JSON.stringify(other));
  const s = run(), before = s.keel.fwd;
  const brief = briefing(s);
  assert.match(brief.objective, /flooding/);
  assert.match(brief.tasks.join(' '), /watertight doors/);
  assert.ok(!brief.criteria.includes('The passage completed.'));
  assert.ok(brief.criteria.some((line) => line.includes('Watertight doors shut') && line.includes('30 s')));
  s.faults.inject('gnssLost');
  while (s.time < 70 && !s.result) s.step();
  assert.ok(s.faults.dr); assert.ok(s.keel.fwd > before);
  near(s.ukc.points[0].draft, s.keel.fwd); assert.ok(s.ukc.heel.total > 0);
  assert.ok(s.emergency.act('master'));
  s.dsc.sendDistress('flooding'); s.dsc.transmit('MAYDAY MAYDAY MAYDAY');
  const rows = assess(s);
  assert.ok(rows.some((r) => r.id === 'em-close'));
  assert.ok(rows.some((r) => r.id === 'dsc-alert' && r.pass));
  assert.ok(!rows.some((r) => r.id === 'dsc-self-cancel'));
  const fire = run({ emergency: 'fire' });
  while (fire.time < 6) fire.step();
  fire.emergency.act('patrol'); while (fire.time < 15) fire.step();
  fire.emergency.act('isolate'); fire.setTelegraph(4); fire.step();
  assert.equal(fire.own.engine, 0); assert.equal(fire.faults.power, 'main');
});
