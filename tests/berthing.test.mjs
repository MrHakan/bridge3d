import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { briefing, assess } from '../js/exercise.js';
import { quayOf, berthTakes, PORT_UKC } from '../js/berths.js';
import { FENDER_GUIDE } from '../js/fenders.js';
import { BERTH_AREAS, BERTH_DRILLS, BERTHING_GUIDE, berthStart, tugsFor, sideTo, angleToQuay } from '../js/berthing.js';

const RAD = Math.PI / 180;
const cache = new Map();
function area(id) {
  if (!cache.has(id)) {
    const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
    const bin = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
    cache.set(id, makeArea(chart, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length))));
  }
  return cache.get(id);
}

/** Her alongside the berth at rest: `side` to the quay, `gap` m off the fenders. */
function layAlongside(s, side = 'port', gap = 0.5) {
  const q = quayOf(s.area.chart.berths[0]), own = s.own, { B } = own.spec;
  const h = Math.atan2(q.ue, q.un) / RAD;
  own.heading = ((side === 'port' ? h : h + 180) + 360) % 360;
  const off = FENDER_GUIDE.depth + B / 2 + gap;
  own.e = q.ae + q.ue * 0.5 * q.L + q.we * off; own.n = q.an + q.un * 0.5 * q.L + q.wn * off;
  own.telegraph = 0; own.engine = 0; own.speed = 0; own.rot = 0; own.drift = [0, 0];
  if (s.hull.mmg) Object.assign(s.hull.mmg.state, { u: 0, v: 0, r: 0 });
}

const run = (s, seconds) => { for (let i = 0; i < seconds * 4 && !s.result; i++) s.step(0.25); };

test('berthing: the choices, and the areas with a berth on their chart', () => {
  assert.deepEqual(Object.keys(BERTH_DRILLS), ['off', 'drill']);
  const withBerths = readdirSync(new URL('../data/areas/', import.meta.url)).filter((f) => f.endsWith('.json'))
    .filter((f) => JSON.parse(readFileSync(new URL(`../data/areas/${f}`, import.meta.url))).berths?.length).map((f) => f.replace('.json', '')).sort();
  assert.deepEqual([...BERTH_AREAS].sort(), withBerths);
});

test('berthing: the tugs by her length, on the side away from the quay', () => {
  assert.deepEqual(tugsFor(220, 'port'), [{ station: 'fore', side: 'starboard' }, { station: 'aft', side: 'starboard' }]);
  assert.deepEqual(tugsFor(140, 'starboard'), [{ station: 'aft', side: 'port' }]);
  assert.deepEqual(tugsFor(95, 'port'), []);
});

test('berthing: her side to the quay and her angle to it, either way along it', () => {
  const b = { quay: [0, 0, 0, 300], side: 'port' };
  assert.equal(sideTo(b, 0), 'port');
  assert.equal(sideTo(b, 180), 'starboard');
  assert.equal(angleToQuay(b, 0), 0);
  assert.equal(angleToQuay(b, 184), 4);
  assert.equal(angleToQuay(b, 90), 90);
});

test('berthing: each berth has a start on the way in, with her clearance all the way to its basin', () => {
  for (const [id, ship] of [['istanbul', 'container'], ['dover', 'ferry'], ['gibraltar', 'container']]) {
    const a = area(id), b = a.chart.berths[0];
    const s = createSession(a, { seed: 1, ship, familiarise: true });
    const T = s.own.spec.T, at = berthStart(b, (e, n) => a.scenario.seabedAt(e, n), T);
    assert.ok(at, `${id}: a start`);
    assert.equal(at.telegraph, BERTHING_GUIDE.telegraph);
    const be = b.basin.e, bn = b.basin.n, d = Math.hypot(be - at.e, bn - at.n);
    assert.ok(d >= b.basin.r && d <= BERTHING_GUIDE.startM + 50, `${id}: ${Math.round(d)} m out`);
    for (let k = 0; k <= 20; k++) {
      const e = at.e + (be - at.e) * k / 20, n = at.n + (bn - at.n) * k / 20;
      assert.ok(a.scenario.seabedAt(e, n) <= -T * (1 + PORT_UKC), `${id}: water on the way in at ${k}/20`);
    }
    const toBasin = (Math.atan2(be - at.e, bn - at.n) / RAD + 360) % 360;
    assert.ok(Math.abs(((at.heading - toBasin + 540) % 360) - 180) < 25, `${id}: heading in (${at.heading} vs ${Math.round(toBasin)})`);
  }
});

test('berthing: the drill starts her on the way in at dead slow, with her tugs, the briefing and no other drill', () => {
  const s = createSession(area('istanbul'), { seed: 4, ship: 'container', berth: 'drill', mob: 'drill', anchor: 'drill' });
  assert.ok(s.berthing);
  assert.equal(s.own.telegraph, BERTHING_GUIDE.telegraph);
  assert.equal(s.mob.drill, false);
  assert.equal(s.anchorBerth, null);
  assert.deepEqual(s.tugs.tugs.map((t) => [t.id, t.side, t.status]), [['fore', 'starboard', 'standby'], ['aft', 'starboard', 'standby']]);
  const tasks = briefing(s).tasks.join(' ');
  assert.match(tasks, /Berth her port side to at Haydarpaşa \(12 m alongside/);
  assert.match(tasks, /Two tugs stand by \(fore and aft, starboard side\)/);
  assert.ok(s.record.events.some((e) => e.text.startsWith('Berth her port side to at Haydarpaşa')));
  assert.equal(briefing(s).objective, 'Istanbul Strait: Bring her in to Haydarpaşa and lay her port side to, alongside and stopped.');
  const wps = s.berthing.waypoints(s.own);
  assert.deepEqual(wps.map((w) => w.name), ['Start', 'Basin', 'Haydarpaşa']);
  for (let k = 1; k < wps.length; k++) for (let i = 0; i <= 10; i++) {
    const e = wps[k - 1].e + (wps[k].e - wps[k - 1].e) * i / 10, n = wps[k - 1].n + (wps[k].n - wps[k - 1].n) * i / 10;
    assert.ok(s.area.scenario.seabedAt(e, n) < -s.own.spec.T, `the way in is water: leg ${k}, ${i}/10`);
  }
  run(s, 120);
  assert.equal(s.result, null, 'two minutes in at dead slow, nothing struck');
  assert.ok(assess(s).some((r) => r.id === 'berth-fast' && r.value === 'Not yet'));
  assert.ok(!assess(s).some((r) => r.id === 'done'), 'no passage to complete');
});

test('berthing: a berth that does not take her, or an area without one, says so and runs no drill', () => {
  const big = createSession(area('istanbul'), { seed: 4, ship: 'tanker', berth: 'drill' });
  assert.equal(big.berthing, null);
  assert.equal(berthTakes(area('istanbul').chart.berths[0], { L: 274, draught: big.own.spec.T }).ok, false);
  assert.match(big.berthDrillNote, /^Haydarpaşa does not take her: 12\.0 m alongside; she needs/);
  const none = createSession(area('istanbul'), { seed: 4, ship: 'container', berth: 'off' });
  assert.equal(none.berthing, null);
  assert.equal(none.berthDrillNote, undefined);
});

for (const hull of ['steering', 'mmg']) {
  test(`berthing (${hull}): stopped alongside, the side briefed, for the guide's time is the drill done`, () => {
    const s = createSession(area('istanbul'), { seed: 4, ship: 'container', hull, berth: 'drill', sea: 'calm', density: 'light' });
    s.own.env.windKn = 0;
    layAlongside(s, 'port');
    run(s, BERTHING_GUIDE.holdS + 30);
    assert.equal(s.result?.kind, 'success', s.result?.text);
    assert.match(s.result.text, /^Alongside Haydarpaşa, port side to, in \d+ min \d\d s/);
    const rows = assess(s), row = (id) => rows.find((r) => r.id === id);
    assert.equal(row('berth-fast').pass, true);
    assert.equal(row('berth-time').pass, true);
    assert.equal(row('berth-thruster').value, 'Not used');
    assert.equal(s.ukc.guide, 1, 'in the berth the port\'s clearance, a tenth of her 9.9 m');
    assert.equal(row('ukc').pass, true, row('ukc').value);
    assert.equal(row('berth-tugs').value, '0 of 2 fast · 0 orders');
  });
}

test('berthing: starboard side to when port was briefed is alongside, but not the berthing asked for', () => {
  const s = createSession(area('istanbul'), { seed: 4, ship: 'container', berth: 'drill', sea: 'calm', density: 'light' });
  s.own.env.windKn = 0;
  layAlongside(s, 'starboard');
  run(s, BERTHING_GUIDE.holdS + 30);
  assert.match(s.result?.text ?? '', /starboard side to \(the briefing gave port side to\)/);
  assert.equal(assess(s).find((r) => r.id === 'berth-fast').pass, false);
});

test('berthing: the first landing graded, the tugs made fast and the thruster used', () => {
  const s = createSession(area('istanbul'), { seed: 4, ship: 'container', hull: 'mmg', berth: 'drill', sea: 'calm', density: 'light' });
  s.own.env.windKn = 0;
  for (const id of ['fore', 'aft']) assert.equal(s.tugs.order(id, 'fast').ok, true);
  run(s, 200);
  assert.ok(s.tugs.tugs.every((t) => t.status === 'fast'));
  s.setThruster(0.5); run(s, 10); s.setThruster(0);
  layAlongside(s, 'port', 6);
  // Coming on bodily at 0.08 m/s (to port, port side to).
  s.hull.mmg.state.v = -0.08;
  run(s, BERTHING_GUIDE.holdS + 60);
  const rows = assess(s), row = (id) => rows.find((r) => r.id === id);
  assert.ok(row('berth-across'), 'a landing');
  assert.equal(row('berth-across').pass, true, row('berth-across').value);
  assert.equal(row('berth-angle').pass, true);
  assert.equal(row('berth-tugs').pass, true);
  assert.equal(row('berth-tugs').value, '2 of 2 fast · 2 orders');
  assert.match(row('berth-thruster').value, /^0 min 1\d s, up to 50%$/);
});
