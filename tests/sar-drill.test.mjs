import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSarDrill, detectionRate, lateralRange, nominalRange, sweepWidth, sarRows, SAR_SCENARIOS, SAR_DRILL_GUIDE, SAR_DRILLS } from '../js/sar-drill.js';
import { intensityOf } from '../js/chart/lights.js';

const NM = 1852, KN = NM / 3600;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('SAR drill detection: the inverse cube law sweeps W on a straight pass, and its rate integrates to the lateral range curve', () => {
  const W = 1 * NM;
  // ∫ p(x) dx over every lateral range is the sweep width.
  let sw = 0;
  for (let x = -20 * NM; x <= 20 * NM; x += 2) sw += lateralRange(Math.abs(x), W) * 2;
  near(sw / W, 1, 0.01, 'sweep width');
  // A pass at 0.4 NM at 10 kn: the rate summed along it gives −ln(1 − p).
  const v = 10 * KN, x = 0.4 * NM;
  let H = 0;
  for (let t = -7200; t <= 7200; t += 0.5) H += detectionRate(Math.hypot(x, v * t), v, W) * 0.5;
  near(1 - Math.exp(-H), lateralRange(x, W), 0.005, 'p(0.4 NM)');
  assert.equal(detectionRate(100, v, 0), 0);
});

test('SAR drill: lights by night at IALA nominal range, sweep widths by sensor', () => {
  near(intensityOf(nominalRange(0.75)), 0.75, 1e-6, 'nominal range inverted');
  const piw = nominalRange(0.75), raft = nominalRange(4.3);
  assert.ok(piw > 0.8 && piw < 1.1, `lifejacket light ${piw} NM`);
  assert.ok(raft > 1.8 && raft < 2.2, `canopy light ${raft} NM`);
  const sc = SAR_SCENARIOS;
  near(sweepWidth('eye', sc.piw, { day: false, visNm: 10 }), piw, 0.02, 'eye at night: the light');
  assert.ok(sweepWidth('eye', sc.piw, { day: false, visNm: 0.3 }) < 0.3, 'in fog');
  assert.equal(sweepWidth('eye', sc.boat, { day: false }), 0, 'no light');
  assert.equal(sweepWidth('radar', sc.raft, {}), 2 * SAR_DRILL_GUIDE.sartNm);
  assert.equal(sweepWidth('radar', sc.piw, {}), 0);
  assert.deepEqual(Object.keys(SAR_DRILLS), ['off', 'raft', 'piw', 'boat']);
});

const make = (scenario, { seed = 7, own = { e: 0, n: 0, heading: 0, speed: 0, spec: { L: 200, B: 32 } }, wind = { windKn: 15, windFrom: 270, visNm: 10, day: true }, current = () => [0.2, 0], water } = {}) =>
  ({ own, d: createSarDrill({ seed, scenario, own, current, env: () => wind, water }) });

test('SAR drill: placed ahead in clear water, the alert after 20 s with a last known position its fix error off the truth', () => {
  const { own, d } = make('raft');
  const o = d.object, r = Math.hypot(o.e - own.e, o.n - own.n) / NM, brg = (Math.atan2(o.e, o.n) * 180) / Math.PI;
  assert.ok(r >= 6.5 && r <= 8, `range ${r}`);
  assert.ok(Math.abs(brg) <= 40, `bearing ${brg}`);
  assert.equal(o.kind, 'sart');
  assert.ok(Math.hypot(d.alertLkp.e - d.truthLkp.e, d.alertLkp.n - d.truthLkp.n) <= SAR_DRILL_GUIDE.fixNm * NM + 1e-6);
  assert.ok(d.truthLkp.t <= -1800 + 20 && d.truthLkp.t >= -3600 + 20);
  // It drifted from the truth to where it is: east with the current, downwind and to a side.
  assert.ok(o.e > d.truthLkp.e);
  assert.equal(d.step(1, 1), null);
  assert.equal(d.state, 'waiting');
  for (let t = 2; t <= 20; t++) d.step(1, t);
  assert.equal(d.state, 'searching');
  assert.equal(d.news[0].kind, 'alert');
  assert.ok(d.grid && d.grid.cols > 5 && d.grid.rows > 5);
  // The same seed, the same place.
  assert.deepEqual(make('raft').d.truthLkp, d.truthLkp === null ? null : make('raft').d.truthLkp);
  assert.notDeepEqual(make('raft', { seed: 8 }).d.truthLkp, d.truthLkp);
  // Nowhere clear: no drill.
  const dry = make('raft', { water: () => false }).d;
  assert.equal(dry.state, 'off');
  assert.equal(dry.step(1, 30), null);
});

test('SAR drill: steaming for it, the SART on the radar within 5 NM first, then the lookout; alongside and stopped, recovered', () => {
  const { own, d } = make('raft', { current: null, wind: { windKn: 0, windFrom: 0, visNm: 10, day: true } });
  own.speed = 12 * KN;
  let t = 0, res = null;
  while (!d.detected.eye && t < 3 * 3600) {
    t += 1;
    own.heading = (Math.atan2(d.object.e - own.e, d.object.n - own.n) * 180) / Math.PI;
    own.e += Math.sin((own.heading * Math.PI) / 180) * own.speed; own.n += Math.cos((own.heading * Math.PI) / 180) * own.speed;
    res = d.step(1, t);
  }
  assert.ok(d.detected.radar, 'the SART');
  assert.ok(d.detected.radar.rangeNm <= 5, `radar at ${d.detected.radar.rangeNm}`);
  assert.ok(d.detected.eye && d.detected.eye.t >= d.detected.radar.t, 'the lookout after');
  assert.equal(d.firstDetection.sensor, 'radar');
  assert.equal(res, null);
  // Alongside her hull, stopped.
  own.speed = 0;
  Object.assign(own, { e: d.object.e - 16 - 10, n: d.object.n, heading: 0 });
  for (let k = 0; k < 60; k++) assert.equal(d.step(1, ++t), null);
  res = d.step(1, ++t);
  assert.equal(res?.kind, 'success', JSON.stringify(res));
  assert.match(res.text, /All 4 persons from the liferaft recovered/);
  assert.equal(d.flotsam().length, 0);
  const rows = sarRows(d, { over: true });
  assert.deepEqual(rows.map((r) => [r.id, r.pass]), [['sar-detected', true], ['sar-coverage', null], ['sar-recovered', true]]);
  assert.match(rows[0].value, /by the radar, the SART/);
});

test('SAR drill: a person in the water at night, no radar echo; called off after 4 h, the coverage of the area she swept', () => {
  const { own, d } = make('piw', { wind: { windKn: 10, windFrom: 0, visNm: 10, day: false } });
  assert.equal(d.object.kind, 'piw');
  // Steaming north-east through the area, never near it.
  own.speed = 10 * KN;
  own.e = d.object.e - 3 * NM; own.n = d.object.n - 3 * NM; own.heading = 45;
  let res = null, t = 0;
  for (; t < 4 * 3600 + 30 && !res; t++) {
    if (t === 900) { own.speed = 0; }
    if (!d.detected.eye) { own.e += Math.sin(Math.PI / 4) * own.speed; own.n += Math.cos(Math.PI / 4) * own.speed; }
    res = d.step(1, t);
  }
  assert.equal(d.detected.radar, undefined, 'no radar echo off a person');
  if (!d.detected.eye) {
    assert.equal(res?.kind, 'sar-lost');
    assert.match(res.text, /Search called off 4 h after the alert/);
  }
  const cov = d.coverage();
  assert.ok(cov && cov.pod > 0 && cov.pod < 1, JSON.stringify(cov));
});

test('SAR drill: the rescue boat goes out within a mile at 5 kn or less, takes the four off the raft and brings them home', () => {
  const { own, d } = make('raft', { current: null, wind: { windKn: 10, windFrom: 0, visNm: 10, day: true } });
  let t = 0, res = null;
  const run = (s, until = () => false) => { for (let k = 0; k < s && !res && !until(); k++) res = d.step(1, ++t); };
  run(30);
  assert.match(d.launch(t, 0), /Nothing sighted yet/);
  own.speed = 0;
  Object.assign(own, { e: d.object.e - 1.5 * NM, n: d.object.n, heading: 0 });
  d.firstDetection = d.detected.eye = { t, sensor: 'eye', rangeNm: 1.5 };
  assert.match(d.launch(t, 0), /Too far for the rescue boat: 1\.5 NM/);
  own.e = d.object.e - 0.3 * NM;
  assert.match(d.launch(t, 7), /Too fast to launch: 7\.0 kn/);
  assert.equal(d.launch(t, 3), null);
  assert.equal(d.boat.side, 1, 'the raft is to starboard');
  assert.match(d.launch(t, 0), /already away/);
  // Rung ahead after the order: it holds on the falls until the way is off.
  own.speed = 7 * KN;
  run(70);
  assert.equal(d.boat.state, 'lowering');
  assert.match(d.boatStatus(t), /holding on the falls/);
  own.speed = 0;
  run(2);
  assert.equal(d.boat.state, 'out');
  run(1200, () => d.boat.state === 'pickup');
  assert.equal(d.boat.state, 'pickup');
  run(60);
  assert.equal(d.boat.aboard, 2);
  assert.match(d.boatStatus(t), /2 of 4 persons in the boat/);
  run(50);
  assert.equal(d.boat.state, 'returning');
  assert.equal(d.flotsam()[0]?.empty, true, 'the raft drifts on, empty');
  run(2400);
  assert.equal(res?.kind, 'success', d.boat.state);
  assert.match(res.text, /All 4 persons from the liferaft recovered by the rescue boat/);
  assert.match(sarRows(d, { over: true }).find((r) => r.id === 'sar-recovered').value, /by the rescue boat/);
});

test('SAR drill: the rescue boat is a logged order, so a rewound run launches it again', async () => {
  const { INPUT_CALLS } = await import('../js/rewind.js');
  assert.deepEqual(INPUT_CALLS.sarDrill, ['launch']);
});
