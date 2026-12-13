import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { STRAIT, SCENARIOS } from '../js/colreg/sim-core.js';
import { DEEP_WATER, withBank, routeCentre, routeHalf, inDeepWaterRoute, deepWaterRoutes } from '../js/areas/deepwater.js';
import { CROSSINGS, PASSAGE_GUIDE, gearLine, passageRows } from '../js/passage.js';
import { assess, briefing } from '../js/exercise.js';

const load = (id) => {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
};

// Steers her along the northbound deep-water route's centre line (the test's helmsman, not the ship's).
const holdRoute = (s) => {
  const n = s.own.n + 700, e = routeCentre(n, 1);
  s.own.heading = (Math.atan2(e - s.own.e, n - s.own.n) * 180 / Math.PI + 360) % 360;
};

test('the bank: 17 m over its crest outside the routes, 24 m in them, the strait as it was beyond', () => {
  const base = SCENARIOS.strait.heightAt.bind(SCENARIOS.strait);
  const h = withBank(base);
  const n = (DEEP_WATER.n0 + DEEP_WATER.n1) / 2;
  const c = STRAIT.centre(n);
  assert.ok(Math.abs(h(c, n) + DEEP_WATER.bankM) < 0.01, `separation zone over the crest: ${h(c, n)}`);
  for (const dir of [1, -1]) assert.ok(Math.abs(h(routeCentre(n, dir), n) + DEEP_WATER.routeM) < 0.01, `route ${dir}: ${h(routeCentre(n, dir), n)}`);
  // Inshore, where the strait was already shallower than the bank, it is as it was; and so is the land.
  const shore = c + STRAIT.halfWidth(n) - 40;
  assert.equal(h(shore, n), base(shore, n));
  // Beyond the tapers the strait is colreg3d's.
  for (const far of [DEEP_WATER.n0 - DEEP_WATER.taper - 50, DEEP_WATER.n1 + DEEP_WATER.taper + 50]) {
    assert.equal(h(routeCentre(far, 1) + 200, far), base(routeCentre(far, 1) + 200, far));
  }
});

test('the chart has the routes the seabed has, inside the lanes, and the sounding agrees', () => {
  const area = load('fictional');
  const dw = area.chart.tss.deepWater;
  assert.equal(dw.length, 2);
  assert.deepEqual(dw.map((d) => d.direction).sort(), ['north', 'south']);
  assert.deepEqual(dw, deepWaterRoutes());
  const n = DEEP_WATER.n0 + 300;
  // The chart's grid and the scenario's seabed see the same bank.
  const inRoute = -area.sample(routeCentre(n, 1), n), outside = -area.sample(STRAIT.centre(n), n);
  assert.ok(Math.abs(inRoute - DEEP_WATER.routeM) < 1.5, `route ${inRoute}`);
  assert.ok(Math.abs(outside - DEEP_WATER.bankM) < 1.5, `bank ${outside}`);
  // Each route lies inside its lane.
  for (const dir of [1, -1]) {
    const inner = Math.abs(routeCentre(n, dir) - STRAIT.centre(n)) - routeHalf(n);
    assert.ok(inner > 40 && inner + 2 * routeHalf(n) < STRAIT.laneHalf(n), `route ${dir} inside its lane`);
  }
  assert.ok(inDeepWaterRoute(routeCentre(n, 1), n) && !inDeepWaterRoute(STRAIT.centre(n), n));
});

test('a loaded Suezmax is constrained by her draught in the strait; a container ship and a ballasted tanker are not', () => {
  const area = load('fictional');
  const tanker = createSession(area, { ship: 'tanker', loading: 'loaded', seed: 3 });
  assert.equal(tanker.own.status, 'cbd');
  assert.equal(tanker.own.entryId, 'constrained-by-draught');
  assert.ok(tanker.keel.mean > 16 && tanker.keel.mean < 17, `draught ${tanker.keel.mean}`);
  const b = briefing(tanker, {});
  assert.ok(b.tasks.some((t) => /constrained by her draught/.test(t) && /Rule 28/.test(t)));
  assert.ok(b.ship.some(([k, v]) => k === 'Status' && /draught/.test(v)));
  for (const [ship, loading] of [['container', 'loaded'], ['tanker', 'ballast']]) {
    const s = createSession(area, { ship, loading, seed: 3 });
    assert.equal(s.own.status, 'underway', `${ship} ${loading}`);
  }
  // Elsewhere she is under way, as before.
  const open = createSession(load('canakkale'), { ship: 'tanker', loading: 'loaded', seed: 3 });
  assert.equal(open.own.status, 'underway');
  assert.equal(open.passage, null);
});

test('the crossings come as she comes to them, the same for the same seed, and the debrief rows follow', () => {
  const area = load('fictional');
  const run = (seed) => {
    const s = createSession(area, { ship: 'container', loading: 'loaded', seed, density: 'light' });
    const sent = [];
    for (let i = 0; i < 1500 / STEP && !s.result; i++) {
      holdRoute(s);
      s.step(STEP);
      for (const c of s.scenario.crossings.crossers) if (c.sent && !sent.some((x) => x.id === c.wave.id)) sent.push({ id: c.wave.id, n: Math.round(s.own.n), t: s.time });
    }
    return { s, sent };
  };
  const a = run(11), b = run(11);
  assert.deepEqual(a.sent, b.sent, 'same seed, same crossings');
  // The netter lies there from the start; the trawler and the tow set out as she comes, in order.
  assert.equal(a.sent[0].id, 'netter');
  const order = a.sent.map((x) => x.id);
  assert.ok(order.indexOf('trawler') > 0 && order.indexOf('tow') > order.indexOf('trawler'), order.join());
  const wave = (id) => a.s.scenario.crossings.waves.find((w) => w.id === id);
  // Sent by distance: when she was still short of where they meet.
  for (const x of a.sent.filter((x) => x.id !== 'netter')) assert.ok(x.n < wave(x.id).meetN, `${x.id} sent at ${x.n}`);
  // Held as she goes, the trawler crosses ahead of her close enough that her gear is in the way.
  const rows = passageRows(a.s.passage);
  const trawl = rows.find((r) => r.id === 'crossing-trawler');
  assert.ok(trawl, rows.map((r) => r.id).join());
  assert.equal(trawl.pass, false, trawl.value);
  assert.match(trawl.value, /her gear 0\.0\d NM/);
  // The assessment carries the passage's rows before 'done'.
  const ids = assess(a.s, {}).map((r) => r.id);
  assert.ok(ids.indexOf('crossing-trawler') > -1 && ids.indexOf('crossing-trawler') < ids.indexOf('done'));
  assert.ok(!ids.includes('dw'), 'not constrained: no deep-water row');
});

test('gear lines: a trawl astern, nets on their bearing, a tow to her barge', () => {
  const ship = { e: 0, n: 0, heading: 90, spec: { L: 20 }, gear: { kind: 'trawl', length: 200 } };
  const trawl = gearLine(ship);
  assert.ok(Math.abs(trawl.from[0] + 10) < 1e-9 && Math.abs(trawl.to[0] + 210) < 1e-9);
  const nets = gearLine({ ...ship, gear: { kind: 'nets', length: 300, bearing: 0 } });
  assert.deepEqual(nets.from, [0, 0]);
  assert.ok(Math.abs(nets.to[1] - 300) < 1e-9);
  const tow = gearLine({ e: 0, n: 0, heading: 0, spec: { L: 30 }, towed: { e: 0, n: -180, heading: 0, spec: { L: 40 }, alive: true } });
  assert.equal(tow.kind, 'tow');
  assert.ok(Math.abs(tow.from[1] + 15) < 1e-9 && Math.abs(tow.to[1] + 200) < 1e-9);
  assert.equal(gearLine({ spec: { L: 10 } }), null);
  assert.ok(CROSSINGS.every((w) => w.rules && w.label) && PASSAGE_GUIDE.gearM > 0);
});

test('a constrained ship that leaves the route over the bank is told how long and how far', () => {
  const area = load('fictional');
  const s = createSession(area, { ship: 'tanker', loading: 'loaded', seed: 5 });
  const n = DEEP_WATER.n0 + 500;
  // Put her just outside the route's limit on the bank's deep side, for a while.
  Object.assign(s.own, { e: routeCentre(n, 1) - routeHalf(n) - 30, n, heading: 0, speed: 0.5 });
  for (let i = 0; i < 20 / STEP; i++) s.passage.step(STEP, s.own, i * STEP);
  const row = passageRows(s.passage).find((r) => r.id === 'dw');
  assert.equal(row.pass, false);
  assert.match(row.value, /20 s outside, up to 30 m/);
});

test('Fable review: a CBD tanker sounds Rule 35(c) in fog; the tow crosses clear of the slip ferries; the ferry is put out late', () => {
  const area = load('fictional');
  // Rule 35(c): her making-way programme sounds one prolonged and two short blasts, and that is right.
  const s = createSession(area, { ship: 'tanker', loading: 'loaded', seed: 3, visibility: 'fog' });
  assert.equal(s.own.status, 'cbd');
  s.setFogProgramme('way');
  for (let i = 0; i < 30 / STEP; i++) { holdRoute(s); s.step(STEP); }
  assert.ok(s.fog.ok >= 1, `signals right: ${s.fog.ok}`);
  assert.equal(s.fog.wrong.length, 0, JSON.stringify(s.fog.wrong));
  s.whistle('P');
  for (let i = 0; i < 20 / STEP; i++) { holdRoute(s); s.step(STEP); }
  assert.equal(s.fog.wrong.at(-1)?.want, 'PSS');
  // The tow's line keeps 400 m from every slip ferry crossing, on every seed's variation.
  const tow = CROSSINGS.find((w) => w.id === 'tow');
  for (const c of SCENARIOS.strait.ferryCrossings) assert.ok(Math.abs(tow.meetN - c) - 200 >= 400, `tow ${tow.meetN} against ferry ${c}`);
  // The ferry waits until own ship is within her `nearM` of the meeting.
  const f = createSession(area, { ship: 'container', loading: 'loaded', seed: 3 });
  const ferry = () => f.scenario.crossings.crossers.find((c) => c.wave.id === 'ferry');
  const meet = f.scenario.crossings.waves.find((w) => w.id === 'ferry').meetN;
  assert.ok(meet - f.own.n > CROSSINGS.at(-1).nearM && !ferry());
  for (let i = 0; i < 2400 / STEP && !f.result && meet - f.own.n > CROSSINGS.at(-1).nearM - 200; i++) { holdRoute(f); f.step(STEP); }
  assert.ok(ferry() && f.traffic.ships.includes(ferry().ship), 'the ferry at her slip');
  // Familiarisation gets the bank's note too.
  const fam = createSession(area, { ship: 'tanker', loading: 'loaded', seed: 3, familiarise: true });
  assert.ok(briefing(fam).tasks.some((x) => /bank/.test(x)));
});
