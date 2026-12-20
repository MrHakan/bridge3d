import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { sunPosition, sunAt, createCompassCheck, compassRows, compassTask, errorWords, eastWest, observationLine, deviationAt, compassHead, COMPASS_GUIDE } from '../js/compass-error.js';
import { altAz } from '../js/celestial.js';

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

test('the standard compass: the deviation card of the owner\'s compass observation app, the compass head', () => {
  // SHIP-STUFF deviation.js: 2.5° E on 000° C, 2.0° W on 090° C, 1.0° W on 180° C, 2.5° E on 270° C; between, a straight line.
  assert.equal(deviationAt(0), 2.5);
  assert.equal(deviationAt(90), -2.0);
  assert.equal(deviationAt(180), -1.0);
  assert.equal(deviationAt(270), 2.5);
  assert.ok(Math.abs(deviationAt(95) + 1.8) < 1e-9);
  assert.ok(Math.abs(deviationAt(360) - 2.5) < 1e-9);
  // True 100°, variation 3° E: magnetic 097°; the compass head C with C + dev = 097°.
  const h = compassHead(100, 3);
  assert.ok(Math.abs(h.head + h.dev - 97) < 0.01, JSON.stringify(h));
  assert.equal(eastWest(1.26), '1.3° E');
  assert.equal(eastWest(-0.44), '0.4° W');
});

test('compass error by amplitude: the run before sunrise, the bearing with the centre on the celestial horizon, both errors', () => {
  const seq = (...v) => () => v.shift() ?? 0.5;
  // rng: error size, HIGH, rising, (altitude), the variation's size, east.
  const c = createCompassCheck({ drill: true, mode: 'amplitude', rng: seq(0.5, 0.2, 0.1, 0.5, 0.5, 0.2), date0: '2026-06-21', lat: 38.0, lon: 15.0, eyeM: 20 });
  assert.equal(c.drill, true);
  assert.equal(c.mode, 'amplitude');
  assert.equal(c.am, true, 'sunrise');
  assert.ok(c.variation > 0, `variation ${c.variation}`);
  assert.match(compassTask(c), /amplitude as it rises/);
  // The sun under at the start; its centre on the celestial horizon six minutes on.
  const at = (t) => altAz('Sun', c.msAt(t), 38, 15).hc;
  assert.ok(at(0) < -0.5, `the sun ${at(0)}° at the start`);
  assert.match(c.observe(0, { utc0: c.utc0, lat: 38, lon: 15, gyroErr: c.err, head: 100 }).why, /below the horizon/);
  let t = 0;
  while (at(t) < 0) t += 1;
  // With her eye at 20 m the lower limb stands about two thirds of a diameter or more over the sea horizon.
  const limb = c.limbAbove(t, c.utc0, 38, 15);
  assert.ok(limb > 0.55 && limb < 0.95, `the lower limb ${limb} of a diameter up`);
  const o = c.observe(t, { utc0: c.utc0, lat: 38, lon: 15, gyroErr: c.err, head: 100 });
  assert.ok(Math.abs(o.worked - o.az) < 0.05, `by the amplitude ${o.worked}, the almanac ${o.az}`);
  assert.ok(Math.abs(((o.gyro - o.worked + 540) % 360) - 180 - c.err) < 0.11);
  assert.match(observationLine(o), /^\d\d:\d\d:\d\d UTC: the sun by the gyro \d{3}\.\d°, by the standard compass \d{3}\.\d° \(ship's head \d{3}° C\), its lower limb 0\.\d of a diameter above the horizon\. Dec N \d+°\d\d\.\d′, lat 38°00\.0′N: amplitude E \d+\.\d° N, true \d{3}\.\d°\.$/);
  // The standard compass error: true less compass, E +.
  const magErr = ((o.worked - o.compass + 540) % 360) - 180;
  assert.ok(Math.abs(magErr - o.magErr) <= 0.26, `${magErr} vs ${o.magErr}`);
  assert.equal(c.enter(t + 30, c.err), false, 'both errors wanted');
  assert.equal(c.enter(t + 30, c.err, magErr), true);
  c.setCorr(c.err);
  const rows = compassRows(c, { over: true });
  assert.deepEqual(rows.map((r) => r.id), ['compass-found', 'compass-time', 'compass-mag', 'compass-horizon', 'compass-corr']);
  assert.deepEqual(rows.map((r) => r.pass), [true, true, true, true, true]);
  // Taken late, the sun a degree up: not on the celestial horizon.
  const late = createCompassCheck({ drill: true, mode: 'amplitude', rng: seq(0.5, 0.2, 0.1, 0.5, 0.5, 0.2), date0: '2026-06-21', lat: 38.0, lon: 15.0 });
  while (at(t) < 1) t += 10;
  late.observe(t, { utc0: late.utc0, lat: 38, lon: 15, gyroErr: late.err, head: 100 });
  late.enter(t + 30, late.err, late.obs[0].magErr);
  assert.equal(compassRows(late, { over: true }).find((r) => r.id === 'compass-horizon').pass, false);
});

test('compass error by Polaris: at night its azimuth from the almanac; no Polaris south of the line', () => {
  const c = createCompassCheck({ drill: true, mode: 'polaris', rng: () => 0.3, date0: '2026-11-10', lat: 36.5, lon: 20 });
  assert.equal(c.mode, 'polaris');
  assert.ok(altAz('Sun', c.msAt(0), 36.5, 20).hc < -11, 'the night');
  const o = c.observe(60, { utc0: c.utc0, lat: 36.5, lon: 20, gyroErr: c.err, head: 250 });
  assert.equal(o.body, 'Polaris');
  assert.ok(Math.abs(o.alt - 36.5) <= 1.5, `Polaris ${o.alt}° up in 36.5° N`);
  assert.ok(o.az < 2 || o.az > 358, `its azimuth ${o.az}`);
  assert.match(observationLine(o), /^\d\d:\d\d:\d\d UTC: Polaris by the gyro \d{3}\.\d°, by the standard compass \d{3}\.\d° \(ship's head \d{3}° C\); its true azimuth \d{3}\.\d° \(the almanac\), altitude \d+°\.$/);
  c.enter(120, c.err, o.magErr + 2);
  const rows = compassRows(c, { over: true });
  assert.equal(rows.find((r) => r.id === 'compass-mag').pass, false, 'the standard compass error 2° out');
  assert.equal(createCompassCheck({ drill: true, mode: 'polaris', date0: '2026-11-10', lat: -20, lon: 20 }).drill, false);
  // In a run: the time of the night, the stars in the sky.
  const s = createSession(load('istanbul'), { seed: 5, compass: 'polaris', date0: '2026-11-10' });
  assert.equal(s.compass.mode, 'polaris');
  assert.equal(s.utc0, s.compass.utc0);
});
