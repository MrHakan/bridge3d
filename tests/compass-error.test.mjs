import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { sunPosition, sunAt, createCompassCheck, compassRows, errorWords, observationLine, COMPASS_GUIDE } from '../js/compass-error.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const G = COMPASS_GUIDE;

test('the sun: declination at the solstices and equinox, its noon height and bearing', () => {
  const at = (iso, lat, lon) => sunPosition(Date.parse(iso), lat, lon);
  assert.ok(Math.abs(at('2026-06-21T12:00:00Z', 0, 0).dec - 23.44) < 0.01);
  assert.ok(Math.abs(at('2026-12-21T12:00:00Z', 0, 0).dec + 23.44) < 0.01);
  assert.ok(Math.abs(at('2024-03-20T03:06:00Z', 0, 0).dec) < 0.01, 'the March equinox, 2024-03-20 03:06 UTC');
  // Off Istanbul on the June solstice: highest at 90° − 41° + 23.44°, due south.
  const day = Date.parse('2026-06-21T00:00:00Z');
  let top = { alt: -90 };
  for (let m = 0; m < 1440; m += 0.25) { const p = sunPosition(day + m * 60000, 41, 29); if (p.alt > top.alt) top = p; }
  assert.ok(Math.abs(top.alt - 72.44) < 0.02, String(top.alt));
  assert.ok(Math.abs(top.az - 180) < 0.2, String(top.az));
  // Morning in the east, afternoon in the west; south of the sun's declination it passes to the north.
  assert.ok(at('2026-06-21T04:00:00Z', 41, 29).az < 90);
  assert.ok(at('2026-06-21T16:00:00Z', 41, 29).az > 270);
  // Off Singapore in June the noon sun is to the north.
  assert.ok(at('2026-06-21T05:05:00Z', 1.2, 103.8).az > 300 || at('2026-06-21T05:05:00Z', 1.2, 103.8).az < 60);
});

test('the sun at a given height, morning or afternoon', () => {
  const am = sunAt('2026-12-19', 41, 29, 18, true), pm = sunAt('2026-12-19', 41, 29, 18, false);
  assert.ok(am < pm);
  for (const t of [am, pm]) assert.ok(Math.abs(sunPosition(Date.parse('2026-12-19T00:00:00Z') + t * 1000, 41, 29).alt - 18) < 0.05);
  assert.equal(sunAt('2026-12-19', 51, 1.4, 18, true), null, 'Dover in December: the sun never reaches 18°');
});

test('compass error drill: the gyro error, a low sun, the bearing, the book, the correction, the debrief', () => {
  const seq = (...v) => () => v.shift() ?? 0.5;
  const c = createCompassCheck({ drill: true, rng: seq(0.5, 0.2, 0.1, 0.5), date0: '2026-12-19', lat: 41, lon: 29 });
  assert.equal(c.drill, true);
  assert.equal(c.err, 1.7, 'HIGH');
  const start = c.sunAt(0, c.utc0, 41, 29);
  assert.ok(start.alt > G.altMin - 0.1 && start.alt < G.altMax + 0.1 && start.az < 180, JSON.stringify(start));
  assert.equal(compassRows(c)[0].pass, null);
  assert.equal(c.enter(10, 1.7), false, 'no entry before a bearing');
  const o = c.observe(60, { utc0: c.utc0, lat: 41, lon: 29, gyroErr: c.err });
  assert.ok(Math.abs(((o.gyro - o.az + 540) % 360) - 180 - 1.7) < 0.11, JSON.stringify(o));
  assert.match(observationLine(o), /^\d\d:\d\d:\d\d UTC: the sun by the gyro \d{3}\.\d°, its true azimuth \d{3}\.\d°, altitude \d+°\.$/);
  assert.equal(c.enter(90, 1.6), true);
  c.setCorr(1.6);
  assert.equal(c.left, 0.1);
  assert.deepEqual(compassRows(c, { over: true }).map((r) => r.pass), [true, true, true]);
  // Named the wrong way round: found, but LOW.
  const w = createCompassCheck({ drill: true, rng: seq(0.5, 0.2, 0.1, 0.5), date0: '2026-12-19', lat: 41, lon: 29 });
  w.observe(60, { utc0: w.utc0, lat: 41, lon: 29, gyroErr: w.err });
  w.enter(1000, -1.7);
  assert.deepEqual(compassRows(w, { over: true }).map((r) => r.pass), [false, false, false]);
  assert.match(compassRows(w)[0].value, /^Entered 1\.7° LOW at 16:40; her gyro's error 1\.7° high$/);
  assert.equal(errorWords(0.04), '0.0°');
  // The sun below the horizon: no bearing.
  assert.match(c.observe(0, { utc0: 0, lat: 41, lon: 29, gyroErr: 0 }).why, /below the horizon/);
  assert.deepEqual(compassRows(createCompassCheck()), []);
});

test('compass error drill: the session runs at the low sun with the gyro off, and the correction feeds the autopilot', () => {
  const area = load('istanbul');
  const s = createSession(area, { seed: 5, compass: 'sun', date0: '2026-12-19' });
  const c = s.compass;
  assert.equal(c.drill, true);
  assert.equal(s.utc0, c.utc0);
  assert.equal(s.own.gyroErr, c.err);
  assert.equal(s.handover.drill, false);
  // The autopilot steers by the gyro: corrected, she comes round to the true course she was given.
  s.steering.setMode('auto');
  s.steering.setTo(90);
  for (let i = 0; i < 12 * 600; i++) s.step();
  const h1 = s.own.heading;
  assert.ok(Math.abs(h1 + c.err - 90) < 2.5, `steered by the gyro: ${h1}`);
  c.setCorr(c.err);
  s.faults.setGyro(c.err, c.corr);
  assert.equal(s.own.gyroErr, 0);
  for (let i = 0; i < 12 * 600; i++) s.step();
  // Corrected, the gyro reads true: she comes round by the error.
  assert.ok(Math.abs(s.own.heading - h1 - c.err) < 0.6, `${h1} → ${s.own.heading}`);
  // Without the drill, the gyro is true and the run's UTC the exercise's.
  const off = createSession(area, { seed: 5 });
  assert.equal(off.own.gyroErr ?? 0, 0);
  assert.equal(off.utc0, 9.5 * 3600);
});
