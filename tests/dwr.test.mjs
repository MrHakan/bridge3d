import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { KN, NM } from '../js/colreg/sim-core.js';
import { laneRoute } from '../js/route.js';
import { assess, briefing, createCoach } from '../js/exercise.js';

const chart = JSON.parse(readFileSync(new URL('../data/areas/dover.json', import.meta.url)));
const grid = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
const dover = makeArea(chart, new Int16Array(grid.buffer, grid.byteOffset, grid.byteLength / 2));
const run = (seed, opts) => createSession(dover, { seed, dwr: 'drill', ...opts });

test('Sandettie: the solo run has its own north-eastbound track, deep enough for the loaded Suezmax', () => {
  const s = run(3, { ship: 'tug', loading: 'ballast' });
  assert.equal(s.own.status, 'cbd');
  assert.equal(s.own.entryId, 'constrained-by-draught');
  assert.equal(s.own.spec.type, 'tanker');
  assert.equal(s.own.spec.T, 16.4);
  assert.equal(s.own.speed, 15 * KN);
  assert.ok(dover.depthAt(20784, 12000) < s.own.spec.T, 'the bank to starboard is too shallow');
  const plan = laneRoute(s.area, s.own, { direction: s.scenario.routeDirection });
  assert.ok(s.scenario.done(plan.waypoints.at(-1)));
  assert.ok(!s.scenario.done({ e: 12000, n: 23000 }), 'running past the finish in the opposite lane is not a passage');
  const dw = s.area.chart.tss.deepWater;
  assert.deepEqual(dw.line.slice(0, 2), [13636, 9651]);
  assert.deepEqual(dw.line.slice(-2), [33333, 28611]);
  const gates = chart.tss.boundaries;
  for (const i of [0, 10]) assert.ok(gates.some((g) => g[0] === dw.limits[i] && g[1] === dw.limits[i + 1]
    && g.at(-2) === dw.limits[i + 2] && g.at(-1) === dw.limits[i + 3]));
  assert.equal(s.own.heading, 37);
  for (let m = 0; m < 10 * NM; m += 50) {
    const e = s.own.e + m * Math.sin(37 * Math.PI / 180), n = s.own.n + m * Math.cos(37 * Math.PI / 180);
    assert.ok(dover.depthAt(e, n) > 22);
    assert.deepEqual(s.scenario.warnings({ e, n, heading: 37 }), []);
  }
  const ordinary = createSession(dover, { seed: 3, ship: 'tanker' });
  assert.equal(ordinary.own.status, 'underway');
  assert.equal(ordinary.area.chart.tss.deepWater, undefined);
  assert.ok(ordinary.own.heading > 180);
});

test('the ferry waits for distance, not time; the seed repeats the four crossings', () => {
  const check = (seed) => {
    const s = run(seed);
    const waves = s.dwr.crossings;
    assert.deepEqual(waves.map((w) => w.id), ['ferry', 'trawler', 'tow', 'yacht']);
    assert.ok(s.traffic.ships.some((t) => t.ferry), 'ordinary ferries still run');
    s.dwr.step(STEP, s.own, 3600);
    assert.ok(waves.every((w) => !w.ship));
    for (const w of waves) {
      const d = w.meet - w.trigger - 1;
      const h = 37 * Math.PI / 180;
      Object.assign(s.own, { e: 13636 + d * Math.sin(h), n: 9651 + d * Math.cos(h) });
      s.dwr.step(STEP, s.own, 3601);
      assert.ok(!w.ship);
      s.own.e += 2 * Math.sin(h); s.own.n += 2 * Math.cos(h);
      s.dwr.step(STEP, s.own, 3602);
      assert.ok(s.traffic.ships.includes(w.ship));
    }
    assert.equal(waves[1].ship.gear.kind, 'trawl');
    assert.equal(waves[2].barge.towedBy, waves[2].ship.id);
    const rows = assess(s).filter((r) => r.id.startsWith('crossing-'));
    assert.deepEqual(rows.map((r) => r.id), waves.map((w) => `crossing-${w.id}`));
    for (const row of rows) assert.match(row.value, /closest [\d.]+ NM.*largest alteration.*lowest STW/);
    assert.match(rows[1].value, /trawl \d+ m/);
    assert.match(rows[2].value, /tow \d+ m/);
    assert.equal(rows[3].pass, null);
    return waves.map((w) => [w.meet, w.ship.e, w.ship.n, w.ship.speed, w.leadS]);
  };
  assert.deepEqual(check(11), check(11));
  assert.notDeepEqual(check(11), check(12));
});

test('crossing log measures the trawl separately and freezes the manoeuvre once clear', () => {
  const s = run(3), log = s.dwr, w = log.crossings[1];
  const h = 37 * Math.PI / 180, m = w.meet - w.trigger + 1;
  const own = { ...s.own, heading: 359, e: 13636 + m * Math.sin(h), n: 9651 + m * Math.cos(h) };
  log.step(STEP, own, 1);
  Object.assign(w.ship, { e: own.e, n: own.n + 210, heading: 0 });
  own.heading = 12; own.speed = 7 * KN;
  log.step(STEP, own, 2);
  w.ship.n += 3000;
  log.step(STEP, own, 3);
  own.heading = 45; own.speed = 0;
  log.step(STEP, own, 4);
  const row = assess(s).find((r) => r.id === 'crossing-trawler');
  assert.equal(row.pass, false);
  assert.equal(row.at, 2);
  assert.match(row.label, /exercise guide.*185 m/);
  assert.match(row.value, /closest 0.11 NM, trawl 0 m; largest alteration 13.0° starboard; lowest STW 7.0 kn/);
});

test('only between the DW gates: ten seconds of grace, cumulative over both sides', () => {
  const s = run(3), log = s.dwr;
  const row = () => assess(s).find((r) => r.id === 'dw');
  const sample = (e, n, dt) => log.step(dt, { ...s.own, e, n }, 120);
  sample(9400, 3000, 120);  // approach
  sample(16500, 13000, 120); // inside
  sample(34900, 34000, 120); // beyond the far gate
  assert.equal(log.outsideS, 0);
  sample(15000, 14000, 10); // across the separation line
  assert.equal(row().pass, true);
  sample(20500, 12000, 2);  // on the bank
  assert.equal(row().pass, false);
  assert.match(row().value, /12 s outside/);
  assert.match(row().label, /guide.*10 s/i);
});

test('CBD: the brief, AIS and the Rule 35(c) signal, even when stopped', () => {
  const s = run(3, { visibility: 'fog' });
  assert.equal(s.sensors().aisNav, 4);
  assert.match(briefing(s).tasks.join(' '), /Rule 28.*Rule 18\(d\)/);
  assert.match(createCoach().update({ time: 9, sensors: s.sensors() }).text, /Rule 28.*Rule 18\(d\)/);
  s.setFogProgramme('way');
  s.step(STEP);
  assert.equal(s.fog.ok, 1);
  s.own.speed = 0;
  s.setTelegraph(0);
  s.setFogProgramme('stopped');
  s.step(STEP);
  assert.equal(s.fog.ok, 2);
  assert.equal(s.fog.sounds.filter((sound) => sound.own && sound.pattern === 'PSS').length, 2);
  s.whistle('P');
  for (let i = 0; i < 20 / STEP; i++) s.step(STEP);
  assert.equal(s.fog.wrong.at(-1)?.want, 'PSS');
});
