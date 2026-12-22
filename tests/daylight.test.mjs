// A run's light (js/daylight.js): dusk begins with the sun over the horizon at its true time, and goes down into the night
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDaylight, lightAt, sunUp, lightsLit, duskPlace, DUSK_GUIDE } from '../js/daylight.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { SHORT } from '../js/setup-choices.js';
import { CHOICE_ICONS } from '../js/setup-icons.js';
import { SETUP_CHOICES } from '../js/net/codec.js';

const DATE = '2026-12-22', ISTANBUL = { date0: DATE, lat: 41.1, lon: 29.05 };
const hm = (s) => new Date(s * 1000).toISOString().slice(11, 16);

test('dusk begins a little before the true sunset, and the sun then goes down to the south-west', () => {
  const d = createDaylight('dusk', ISTANBUL), at = (min) => d.sunAt(min * 60, d.utc0, ISTANBUL.lat, ISTANBUL.lon);
  // Sunset at Istanbul on 22 December is at 14:39 UTC (17:39 there), its upper limb gone.
  assert.ok(d.utc0 > 14.25 * 3600 && d.utc0 < 14.6 * 3600, hm(d.utc0));
  assert.ok(at(0).alt > DUSK_GUIDE.startAlt && at(0).alt < 3, `${at(0).alt}`);
  let set = 0;
  while (at(set).alt > -0.27) set++;
  assert.equal(hm(d.utc0 + set * 60).slice(0, 4), '14:3', `it sets at ${hm(d.utc0 + set * 60)}`);
  assert.ok(at(0).az > 230 && at(0).az < 245, `${at(0).az}`);
  for (let m = 1; m < 90; m++) assert.ok(at(m).alt < at(m - 1).alt && at(m).az > at(m - 1).az, `${m} min`);
  // Dark within two hours, and dark it stays: the next morning does not come up over a bridge set for the night.
  assert.ok(d.dark > 3600 && d.dark < 2 * 3600);
  assert.equal(lightAt(at(20 * 60).alt), 0);
  assert.deepEqual(at(20 * 60), at(d.dark / 60));
});

test('the light goes down with the sun without a jump, and its own light leaves the sea as it sets', () => {
  assert.deepEqual([lightAt(60), lightAt(-60), sunUp(5), sunUp(-1)], [1, 0, 1, 0]);
  let last = 1;
  for (let a = 15; a > -15; a -= 0.05) {
    const x = lightAt(a);
    assert.ok(x <= last && last - x < 0.012, `${a.toFixed(2)}°: ${last} to ${x}`);
    last = x;
  }
  assert.ok(Math.abs(lightAt(0) - 0.46) < 0.03, 'half-way with the sun on the horizon');
});

test('day and night stand as they were; where the sun does not reach the horizon, dusk is six in the evening by the sun', () => {
  assert.deepEqual(createDaylight('day'), { kind: 'day', dusk: false, utc0: 9.5 * 3600 });
  assert.deepEqual(createDaylight('night'), { kind: 'night', dusk: false, utc0: 21.5 * 3600 });
  assert.deepEqual([lightsLit('day'), lightsLit('dusk'), lightsLit('night')], [false, true, true]);
  const polar = createDaylight('dusk', { date0: DATE, lat: 80, lon: 30 });
  assert.equal(hm(polar.utc0), '16:00');
  assert.ok(Number.isFinite(polar.sunAt(0, polar.utc0, 80, 30).alt));
});

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

test('a session at dusk: her clock at sunset, the night\'s rules, one hour for every bridge of an exercise', () => {
  const area = load('istanbul'), run = (o) => createSession(area, { seed: 5, density: 'light', date0: DATE, ...o });
  const s = run({ daylight: 'dusk' });
  assert.equal(s.options.daylight, 'dusk');
  assert.ok(s.daylight.dusk);
  assert.equal(s.utc0, s.daylight.utc0);
  assert.ok(Math.abs(s.utc0 - createDaylight('dusk', ISTANBUL).utc0) < 120, hm(s.utc0));
  for (let i = 0; i < 40; i++) s.step();
  assert.ok(s.time > 39 * STEP);
  // The clocks by day and by night as before; an unknown light is day.
  assert.equal(run({ daylight: 'day' }).utc0, 9.5 * 3600);
  assert.equal(run({ daylight: 'night' }).utc0, 21.5 * 3600);
  assert.equal(run({ daylight: 'noon' }).options.daylight, 'day');
  // The watch is taken over with the night orders, and the vessels in sight are told by their lights.
  assert.deepEqual(['day', 'dusk', 'night'].map((daylight) => run({ daylight, handover: 'on' }).handover.checks.includes('eyes')), [false, true, true]);
  assert.equal(run({ daylight: 'dusk', identify: 'on' }).identify.night, true);
  // Two ships of one exercise far apart have one place for their sunset.
  assert.deepEqual(duskPlace(area, { e: 0, n: 0 }, {}), duskPlace(area, { e: 9000, n: -9000 }, {}));
  assert.notDeepEqual(duskPlace(area, { e: 0, n: 0 }, null), duskPlace(area, { e: 9000, n: -9000 }, null));
});

test('dusk is a choice in the setup and on the wire', () => {
  assert.equal(SHORT['daylight:dusk'], 'Dusk');
  assert.ok(CHOICE_ICONS['daylight:dusk']);
  assert.ok(SETUP_CHOICES.daylight('dusk') && !SETUP_CHOICES.daylight('noon'));
});
