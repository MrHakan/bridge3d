// The blind inquiry file (js/blind.js): names and scores out, and read back for the viewer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blindRecord, readBlind, shipLabel, orderText, canBlind, BlindError, BLIND_FORMAT } from '../js/blind.js';
import { createRecorder } from '../js/exercise.js';
import { readout } from '../js/blind-viewer.js';

function session() {
  const record = createRecorder();
  const ships = [
    { id: 't7', alive: true, e: 1000, n: 2000, heading: 180, spec: { name: 'MAREN STAR', L: 180, B: 30 } },
    { id: 't3', alive: true, e: -500, n: 800, heading: 90, spec: { name: 'MAREN', L: 60, B: 11 } }
  ];
  const s = {
    time: 0, area: { id: 'istanbul' }, shipLabel: 'Kuzey Yildizi', seed: 4, options: { mode: 'exam' },
    own: { e: 0, n: 0, heading: 0, speed: 5, telegraph: 3, helm: 0, rudder: 0, spec: { name: 'Kuzey Yildizi', L: 150, B: 24.2 } },
    steering: { mode: 'hand' }, traffic: { ships: [ships[0]] }, ukc: { net: 8 },
    encounters: { orders: [{ time: 30, kind: 'helm', value: 10, from: 0 }, { time: 12, kind: 'engine', value: 2, from: 3 }] },
    result: { kind: 'collision', time: 60, text: 'Collision with MAREN STAR: 4 of 10 criteria met' }, record
  };
  record.sample(s, 9.7, true);
  s.time = 10; s.traffic.ships = ships; s.own.n = 50; record.sample(s, 9.7, true);
  s.time = 20; s.own.n = 100; s.own.rudder = 10; record.sample(s, 9.5, true);
  record.event(15, 'alert', 'Dangerous target MAREN STAR: CPA 0.10 NM in 4.0 min', { level: 'alarm', id: 'cpa-t7' });
  record.event(16, 'alert', 'Dangerous target Maren: CPA 0.30 NM in 6.0 min', { level: 'warning', id: 'cpa-t3' });
  record.event(18, 'ack', 'Acknowledged after 3 s: Dangerous target MAREN STAR: CPA 0.10 NM in 4.0 min', { level: 'alarm', id: 'cpa-t7', after: 3 });
  record.event(19, 'note', 'Rule 15: Kuzey Yildizi was the give-way vessel and stood on.');
  record.event(60, 'result', s.result.text, { level: 'alarm' });
  return s;
}

test('blind file: no ship\'s name, no score, no coach\'s note, no seed', () => {
  const s = session();
  const out = blindRecord(s, { appVersion: '0.66.0', route: { waypoints: [{ e: 0, n: 0 }, { e: 10.4, n: 900.6 }] } });
  const text = JSON.stringify(out).toLowerCase();
  for (const word of ['maren', 'kuzey', 'criteria', 'Rule 15', 'give-way', 'exam', '"seed"', 't7', 't3', 'collision']) assert.ok(!text.includes(word), word);
  assert.equal(out.format, BLIND_FORMAT);
  assert.equal(out.area, 'istanbul');
  assert.deepEqual(out.own, { L: 150, B: 24.2 });
  assert.deepEqual(out.route, [[0, 0], [10, 901]]);
  // The others numbered as first seen: t7 in the first sample, t3 from the second.
  assert.deepEqual(out.ships, [[1, 'Ship A', 180, 30], [2, 'Ship B', 60, 11]]);
  assert.deepEqual(out.samples[1].traffic, [1, 1000, 2000, 180, 2, -500, 800, 90]);
  // The longer name goes first, so MAREN STAR is not left as "Ship B STAR".
  assert.deepEqual(out.events.map((e) => [e.t, e.kind, e.text]), [
    [12, 'order', orderText({ kind: 'engine', value: 2 })],
    [15, 'alert', 'Dangerous target Ship A: CPA 0.10 NM in 4.0 min'],
    [16, 'alert', 'Dangerous target Ship B: CPA 0.30 NM in 6.0 min'],
    [18, 'ack', 'Acknowledged after 3 s: Dangerous target Ship A: CPA 0.10 NM in 4.0 min'],
    [30, 'order', 'Helm: Starboard 10°']
  ]);
  assert.equal(out.events[1].level, 'alarm');
  assert.equal(out.end, 60);
});

test('blind file read back: the replay\'s record, route and events', () => {
  const s = session();
  const data = JSON.parse(JSON.stringify(blindRecord(s, { appVersion: '0.66.0', route: { waypoints: [{ e: 0, n: 0 }, { e: 0, n: 900 }] } })));
  const f = readBlind(data);
  assert.equal(f.areaId, 'istanbul');
  assert.equal(f.record.duration, 20);
  assert.equal(f.record.at(15).n, 50);
  assert.equal(f.record.ships.get(1).name, 'Ship A');
  assert.deepEqual(f.route, { waypoints: [{ e: 0, n: 0 }, { e: 0, n: 900 }] });
  // The alerts mark own track (js/replay.js); the orders are only listed.
  assert.deepEqual(f.record.events.map((e) => e.kind), ['alert', 'alert', 'ack']);
  assert.equal(f.events.length, 5);
  assert.match(readout(f.record.at(20)), /^HDG 000° · STW .* kn · SOG 9\.5 kn · Rudder 10° stbd · /);
  assert.throws(() => readBlind({ format: 'bridge3d-vdr' }), BlindError);
  assert.throws(() => readBlind({ ...data, version: 99 }), /newer bridge3d/);
  assert.throws(() => readBlind({ ...data, samples: [] }), /no track/);
});

test('blind file: labels past Z, and only where her metres are an area\'s', () => {
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(shipLabel), ['Ship A', 'Ship Z', 'Ship AA', 'Ship AB', 'Ship ZZ', 'Ship AAA']);
  const s = session();
  assert.equal(canBlind(s), true);
  assert.equal(canBlind({ ...s, area: { id: 'med' } }), false);
  assert.equal(canBlind({ ...s, record: createRecorder() }), false);
});
