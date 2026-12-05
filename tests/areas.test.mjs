// Areas and the simulation session: geography, traffic placement, current, lanes and the step loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, createAxis, createSampler, AREA_LIST } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { KN } from '../js/colreg/sim-core.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const fictional = load('fictional');
const istanbul = load('istanbul');

test('both areas are listed and load', () => {
  assert.deepEqual(AREA_LIST.map((a) => a.id), ['fictional', 'istanbul']);
  assert.equal(fictional.scenario.id, 'strait');
  assert.equal(istanbul.scenario.id, 'istanbul');
});

test('sampler interpolates bilinearly and clamps at the edges', () => {
  const s = createSampler({ e0: 0, n0: 0, step: 10, cols: 2, rows: 2, scale: 0.1 }, new Int16Array([0, 100, 200, 300]));
  assert.equal(s(5, 5), 15);
  assert.equal(s(-50, -50), 0);
  assert.ok(Math.abs(s(500, 500) - 30) < 0.01);
});

test('Istanbul geography: landmarks on land, the strait navigable end to end', () => {
  const P = istanbul.projection, d = (lat, lon) => istanbul.depthAt(...P.toEN(lat, lon));
  // Land: Çamlıca Hill (Asia), Beyazıt (historic peninsula), Rumelihisarı fortress.
  for (const [lat, lon, name] of [[41.0273, 29.0687, 'Çamlıca'], [41.0106, 28.9640, 'Beyazıt'], [41.0855, 29.0565, 'Rumelihisarı']]) {
    assert.ok(d(lat, lon) < 0, `${name} is land`);
  }
  // Water: off Kız Kulesi, mid-channel at Bebek, the northern entrance.
  for (const [lat, lon, name] of [[41.0185, 29.0040, 'Kız Kulesi'], [41.0770, 29.0520, 'Bebek'], [41.2300, 29.1300, 'northern entrance']]) {
    assert.ok(d(lat, lon) > 20, `${name} is deep water (${d(lat, lon).toFixed(1)} m)`);
  }
  // The axis is the strait (33–35 km) and stays in water deeper than a large ship's draught.
  const ax = istanbul.scenario.axis;
  assert.ok(ax.length > 32000 && ax.length < 36000, `axis ${ax.length} m`);
  for (let s = 0; s <= ax.length; s += 250) {
    const p = ax.at(s);
    assert.ok(istanbul.depthAt(p.e, p.n) > 15, `axis at ${s} m: ${istanbul.depthAt(p.e, p.n).toFixed(1)} m`);
  }
  // Narrowest near Rumelihisarı: about 700 m between the shores.
  const narrow = Math.min(...ax.points.map((p) => p[2]));
  assert.ok(narrow > 250 && narrow < 450, `narrowest half-width ${narrow}`);
});

test('axis helpers: locate inverts at and lanes keep to the right of travel', () => {
  const ax = istanbul.scenario.axis;
  const p = ax.at(15000);
  const off = 150;
  const q = ax.locate(p.e + p.un * off, p.n - p.ue * off);
  assert.ok(Math.abs(q.dist - 15000) < 30 && Math.abs(q.lateral - off) < 5, JSON.stringify(q));
  const north = ax.lane(0.45, true);
  const mid = north[Math.floor(north.length / 2)];
  assert.ok(ax.locate(...mid).lateral > 0, 'northbound lane is east of the axis (starboard side)');
  const straight = createAxis([[0, 0, 500], [0, 1000, 500], [0, 2000, 500]]);
  assert.equal(straight.length, 2000);
  assert.ok(Math.abs(straight.locate(100, 500).lateral - 100) < 1e-9);
});

test('Istanbul current sets south, strongest in the narrows, slack beyond the entrances', () => {
  const sc = istanbul.scenario, ax = sc.axis;
  const knAt = (s, lat = 0) => {
    const p = ax.at(s);
    const [ce, cn] = sc.current(p.e + p.un * lat, p.n - p.ue * lat);
    return { kn: Math.hypot(ce, cn) / KN, along: (ce * p.ue + cn * p.un) / KN };
  };
  const narrowS = ax.points.reduce((best, pt, i) => (pt[2] < ax.points[best][2] ? i : best), 0) * (ax.length / (ax.points.length - 1));
  const narrows = knAt(narrowS);
  assert.ok(narrows.along < -2.5, `sets against northbound travel in the narrows: ${narrows.along.toFixed(2)} kn`);
  assert.ok(narrows.kn <= 3.8 + 1e-9);
  assert.ok(knAt(narrowS, 300).kn < narrows.kn, 'slacker towards the bank');
  const [oe, on] = sc.current(ax.at(0).e - 6000, ax.at(0).n - 6000);
  assert.equal(Math.hypot(oe, on), 0, 'no current well out in the Sea of Marmara');
});

test('Istanbul lane warnings name the rule and the exercise guide', () => {
  const sc = istanbul.scenario, p = sc.axis.at(12000);
  const ship = (lat, heading) => ({ e: p.e + p.un * lat, n: p.n - p.ue * lat, heading });
  assert.deepEqual(sc.warnings(ship(200, p.heading)), []);
  assert.equal(sc.warnings(ship(-200, p.heading))[0].id, 'lane');
  assert.equal(sc.warnings(ship(-200, p.heading + 180)).length, 0);
  const zone = sc.warnings(ship(10, p.heading))[0];
  assert.equal(zone.id, 'zone');
  assert.match(zone.text, /exercise guide/);
});

for (const area of [fictional, istanbul]) {
  test(`${area.id}: traffic starts afloat and clear of own ship; session steps deterministically`, () => {
    const a = createSession(area, { seed: 11, density: 'heavy' });
    const b = createSession(area, { seed: 11, density: 'heavy' });
    assert.ok(a.traffic.ships.length >= 8, `${a.traffic.ships.length} ships`);
    for (const t of a.traffic.ships) {
      assert.equal(area.scenario.isLand(t.e, t.n), false, `${t.spec.name} on land`);
      assert.ok(Math.hypot(t.e - a.own.e, t.n - a.own.n) > 300, `${t.spec.name} too close at start`);
    }
    assert.ok(area.depthAt(a.own.e, a.own.n) > a.own.spec.T + 5, 'own ship starts with water under the keel');
    for (let i = 0; i < 240; i++) { a.step(); b.step(); }
    assert.equal(a.time, 240 * STEP);
    assert.equal(a.own.e, b.own.e);
    assert.equal(a.traffic.ships.length, b.traffic.ships.length);
    assert.ok(a.own.speed > 3 * KN, 'own ship gathers way');
    assert.ok(a.track.length >= 6);
    const sen = a.sensors();
    for (const k of ['hdg', 'cog', 'sog', 'stw', 'depth']) assert.ok(Number.isFinite(sen[k]), k);
    assert.ok(a.targets().every((t) => Number.isFinite(t.range)));
  });
}

test('advance() runs whole steps at the chosen warp and stops at a result', () => {
  const s = createSession(fictional, { seed: 3 });
  s.setWarp(2);
  assert.equal(s.advance(0.5), 8);       // 0.5 s × 4 = 2 s = 8 steps
  s.paused = true;
  assert.equal(s.advance(1), 0);
  s.paused = false;
  s.result = { kind: 'success' };
  assert.equal(s.advance(1), 0);
  s.result = null;
  s.setHelm(99);
  assert.equal(s.own.helm, 35);
  s.setTelegraph(9);
  assert.equal(s.own.telegraph, 4);
});

test('grounding ends the session', () => {
  const s = createSession(istanbul, { seed: 5, density: 'light' });
  // Put own ship just off the shore, heading for it at speed.
  const p = s.scenario.axis.at(20000);
  Object.assign(s.own, { e: p.e + p.un * (p.half - 60), n: p.n - p.ue * (p.half - 60), heading: (p.heading + 90) % 360, speed: 8 * KN });
  s.setTelegraph(4);
  for (let i = 0; i < 4 * 240 && !s.result; i++) s.step();
  assert.equal(s.result?.kind, 'grounding');
});
