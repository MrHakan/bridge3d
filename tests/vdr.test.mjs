// The VDR record and the bell book from a run (js/vdr.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { vdrRecord, bellBook, utcText, VDR_FORMAT } from '../js/vdr.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');

function run() {
  const s = createSession(istanbul, { density: 'light', seed: 3 });
  const steps = (sec) => { const end = s.time + sec; while (s.time < end - 1e-9) s.step(); };
  steps(30);
  s.own.telegraph = 2;
  steps(40);
  s.own.helm = 10;
  s.own.telegraph = 1;
  steps(40);
  s.record.event(s.time, 'note', 'A note for the record.');
  steps(10);
  return s;
}

test('utc: hh:mm:ss of the day, on past midnight', () => {
  assert.equal(utcText(9.5 * 3600), '09:30:00');
  assert.equal(utcText(86400 + 61.9), '00:01:01');
  assert.equal(utcText(-1), '23:59:59');
});

test('VDR record: her ship, the samples in UTC with position, speeds, orders and the ships about her, and the events', () => {
  const s = run();
  const v = JSON.parse(JSON.stringify(vdrRecord(s, { appVersion: '9.9.9', areaId: 'istanbul' })));
  assert.equal(v.format, VDR_FORMAT);
  assert.equal(v.app, '9.9.9');
  assert.equal(v.area, 'istanbul');
  assert.equal(v.ship.L, s.own.spec.L);
  assert.equal(v.samples.length, s.record.samples.length);
  assert.ok(v.samples.length >= 20, `${v.samples.length} samples`);
  const first = v.samples[0], last = v.samples.at(-1);
  assert.equal(first.utc, utcText(s.utc0 + s.record.samples[0].t));
  assert.equal(v.utcStart, first.utc);
  // Her position in degrees, where the projection puts her.
  const [lat, lon] = s.projection.toLatLon(s.record.samples.at(-1).e, s.record.samples.at(-1).n);
  assert.ok(Math.abs(last.lat - lat) < 1e-6 && Math.abs(last.lon - lon) < 1e-6);
  assert.ok(lat > 40.9 && lat < 41.3 && lon > 28.9 && lon < 29.3, `${lat}, ${lon}`);
  assert.equal(last.telegraph, 1);
  assert.ok(v.samples.some((x) => x.telegraph === 2));
  assert.ok(last.rudder > 5 && last.helm === 10);
  for (const k of ['hdg', 'stw', 'sog', 'steer', 'ukc']) assert.ok(k in last, k);
  // The ships about her: [id, lat, lon, heading], each id among the ships.
  const ids = new Set(v.ships.map((x) => x.id));
  const seen = v.samples.flatMap((x) => x.traffic);
  assert.ok(seen.length > 0, 'traffic about her');
  assert.ok(seen.every((t) => t.length === 4 && ids.has(t[0]) && Number.isFinite(t[1]) && Number.isFinite(t[2])));
  // The events in UTC.
  const note = v.events.find((e) => e.text === 'A note for the record.');
  assert.ok(note && note.kind === 'note' && /^\d\d:\d\d:\d\d$/.test(note.utc));
});

test('bell book: the start order, then each engine order with the one before it, in UTC, with her SOG and position', () => {
  const s = run();
  const text = bellBook(s, { areaLabel: 'Istanbul Strait' });
  const lines = text.trim().split('\n');
  assert.match(lines[0], /^BELL BOOK {2}.+, Istanbul Strait$/);
  const rows = lines.filter((l) => /^\d\d:\d\d:\d\d /.test(l));
  const orders = s.encounters.orders.filter((o) => o.kind === 'engine');
  assert.equal(orders.length, 2);
  assert.equal(rows.length, 1 + orders.length);
  assert.match(rows[0], /\(run start\)/);
  assert.match(rows[1], new RegExp(`^${utcText(s.utc0 + orders[0].time)} +Slow ahead +Half ahead +\\d+\\.\\d +\\d\\d°\\d\\d\\.\\d\\d'N \\d{3}°\\d\\d\\.\\d\\d'E$`));
  assert.match(rows[2], /Dead slow ahead +Slow ahead/);
  assert.match(lines.at(-1), /^2 engine orders\.$/);
});
