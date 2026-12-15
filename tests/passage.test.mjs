// Mariner's objects of a passage plan (js/passage.js): AUTO's from the lane plan and the safety contour,
// the hand-drawn ones, their alerts, the route check and the frame shift.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { laneRoute, buildRoute } from '../js/route.js';
import {
  autoObjects, watchObjects, abortsPassed, checkObjects, clearingThrough, shiftObjects, convexHull, inPolygon,
  trackPoints, nearestOnTrack, bearingTo, PASSAGE_GUIDE
} from '../js/passage.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const NM = 1852;
const diff = (a, b) => ((a - b + 540) % 360) - 180;

function plan(id, safetyContour = 12) {
  const area = load(id);
  const s = createSession(area, { density: 'light', seed: 3 });
  const route = laneRoute(area, s.own, { direction: s.scenario.routeDirection ?? 'north', safetyContour });
  return { area, s, route, objs: autoObjects(area, route, { safetyContour, lights: area.chart.lights ?? [] }) };
}

test('geometry: a convex hull and a point in a polygon', () => {
  const hull = convexHull([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5], [2, 8]]);
  assert.equal(hull.length, 4);
  assert.ok(inPolygon(hull, 5, 5) && !inPolygon(hull, 11, 5));
});

test('AUTO on the Istanbul lane plan: no-go areas beside the corridor, abort points before the narrows, clearing bearings that hold along the track', () => {
  const { area, route, objs } = plan('istanbul');
  const nogos = objs.filter((o) => o.kind === 'nogo'), aborts = objs.filter((o) => o.kind === 'abort'), lines = objs.filter((o) => o.kind === 'clearing');
  assert.ok(nogos.length >= 10, `${nogos.length} no-go areas`);
  // Each over water shallower than the 12 m safety contour, none on the track itself.
  const track = trackPoints(route, 40);
  for (const g of nogos) {
    assert.ok(g.ring.length >= 3);
    assert.ok(!track.some((p) => inPolygon(g.ring, p.e, p.n)), `${g.id} over the track`);
    const [cx, cy] = g.ring.reduce(([a, b], q) => [a + q[0] / g.ring.length, b + q[1] / g.ring.length], [0, 0]);
    void cx; void cy;
  }
  assert.ok(nogos.every((g) => g.ring.some(([e, n]) => area.depthAt(e, n) < 12)), 'shallow water in each');
  // Abort points: on the track, a mile before where the narrows begin, in order.
  assert.ok(aborts.length >= 1 && aborts.length <= PASSAGE_GUIDE.abortMax, `${aborts.length} abort points`);
  aborts.forEach((a, i) => {
    assert.equal(a.name, `ABORT ${i + 1}`);
    assert.ok(nearestOnTrack(route, a.e, a.n).d < 25, 'on the track');
    assert.ok(Math.abs(a.before - a.s - PASSAGE_GUIDE.abortNm * NM) < PASSAGE_GUIDE.stepM, 'a mile before');
    assert.ok(a.width < PASSAGE_GUIDE.narrowM);
    if (i) assert.ok(a.s > aborts[i - 1].s);
  });
  // Clearing bearings: from a named light; the track along it on the safe side, its danger on the other.
  assert.ok(lines.length >= 2, `${lines.length} clearing bearings`);
  for (const c of lines) {
    const g = nogos.find((x) => x.id === c.nogo);
    const along = track.filter((p) => p.s >= c.s0 && p.s <= c.s1);
    const ok = (e, n) => { const d = diff(bearingTo(e, n, c.mark.e, c.mark.n), c.brg); return c.sense === 'NMT' ? d <= 0 : d >= 0; };
    assert.ok(c.mark.name && along.length > 2);
    assert.ok(along.every((p) => ok(p.e, p.n)), `${c.mark.name} ${c.sense} ${c.brg}: the track`);
    assert.ok(g.ring.every(([e, n]) => !ok(e, n) || Math.abs(diff(bearingTo(e, n, c.mark.e, c.mark.n), c.brg)) < 1), `${c.mark.name}: the danger`);
    // Watched along it: no alert on the track.
    const mid = along[Math.floor(along.length / 2)];
    assert.equal(watchObjects([c], mid, { along: mid.s }).length, 0);
  }
});

test('AUTO follows the safety contour: a deeper one, more water no-go', () => {
  const a = plan('istanbul', 10), b = plan('istanbul', 30);
  const area = (objs) => objs.filter((o) => o.kind === 'nogo').reduce((t, g) => {
    let s = 0;
    for (let i = 0, j = g.ring.length - 1; i < g.ring.length; j = i++) s += g.ring[j][0] * g.ring[i][1] - g.ring[i][0] * g.ring[j][1];
    return t + Math.abs(s) / 2;
  }, 0);
  assert.ok(area(b.objs) > area(a.objs) * 1.2, `${area(a.objs)} → ${area(b.objs)} m²`);
});

test('watch: in a no-go area, one ahead, an abort point coming up and passed, a clearing bearing crossed', () => {
  const box = (e, n, h) => [[e - h, n - h], [e + h, n - h], [e + h, n + h], [e - h, n + h]];
  const nogo = { kind: 'nogo', id: 'NG-U1', ring: box(0, 1000, 100), auto: false };
  // Heading north at 10 kn: 900 m ahead is 2.9 min.
  const ahead = watchObjects([nogo], { e: 0, n: 0 }, { cog: 0, sog: 10 * NM / 3600, minutes: 3 });
  assert.deepEqual(ahead.map((a) => [a.id, a.level]), [['nogo-ahead-NG-U1', 'caution']]);
  assert.equal(watchObjects([nogo], { e: 0, n: 0 }, { cog: 90, sog: 5 }).length, 0, 'not on her course');
  assert.deepEqual(watchObjects([nogo], { e: 0, n: 1000 }, { cog: 0, sog: 5 }).map((a) => a.level), ['warning']);
  const abort = { kind: 'abort', id: 'AB1', name: 'ABORT 1', e: 0, n: 0, s: 5000, auto: true };
  assert.equal(watchObjects([abort], { e: 0, n: 0 }, { along: 4000 }).length, 0);
  assert.match(watchObjects([abort], { e: 0, n: 0 }, { along: 4500 })[0].text, /^ABORT 1 in 0\.27 NM/);
  assert.equal(watchObjects([abort], { e: 0, n: 0 }, { along: 5100 }).length, 0);
  assert.deepEqual(abortsPassed([abort], 4990, 5010).map((a) => a.id), ['AB1']);
  assert.equal(abortsPassed([abort], 5010, 5020).length, 0);
  assert.equal(abortsPassed([abort], null, 5010).length, 0);
  // A light due north; NMT 005°: bearing it 010° is the wrong side.
  const line = { kind: 'clearing', id: 'CB-U1', mark: { e: 0, n: 5000, name: 'Light' }, brg: 5, sense: 'NMT', auto: false };
  assert.equal(watchObjects([line], { e: 0, n: 0 }).length, 0);
  const wrong = watchObjects([line], { e: -900, n: 0 });
  assert.equal(wrong[0].level, 'warning');
  assert.match(wrong[0].text, /^Clearing bearing: Light NMT 005°, bears 010°$/);
  assert.equal(watchObjects([line], { e: -900, n: -20 * NM }).length, 0, 'beyond the range it is watched in');
});

test('by hand: a clearing bearing takes its sense from the safe side; a no-go across a leg fails the route check; AUTO areas do not', () => {
  const mark = { e: 0, n: 5000, name: 'Light' };
  // The line through (500, 0): bearing 354°; the track to the west of it bears the light more.
  const c = clearingThrough(mark, 500, 0, { e: -200, n: 0 });
  assert.equal(c.brg, 354);
  assert.equal(c.sense, 'NLT');
  assert.equal(clearingThrough(mark, 500, 0, { e: 900, n: 0 }).sense, 'NMT');
  const route = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 4000 }, { e: 2000, n: 6000 }]);
  const nogo = { kind: 'nogo', id: 'NG-U1', ring: [[-50, 1800], [300, 1800], [300, 2200], [-50, 2200]], auto: false };
  const found = checkObjects(route, [nogo]);
  assert.deepEqual(found.map((f) => [f.leg, f.kind]), [[0, 'nogo']]);
  assert.match(found[0].text, /^Leg 1 track runs into no-go area NG-U1$/);
  assert.equal(checkObjects(route, [{ ...nogo, ring: nogo.ring.map(([e, n]) => [e + 150, n]) }])[0].text, 'Leg 1 corridor runs into no-go area NG-U1');
  assert.equal(checkObjects(route, [{ ...nogo, auto: true }]).length, 0);
  assert.equal(checkObjects(route, [{ ...nogo, ring: nogo.ring.map(([e, n]) => [e + 900, n]) }]).length, 0);
});

test('a frame rebase moves the objects with it', () => {
  const T = { e: (e) => e - 1000, n: (n) => n + 500 };
  const [g, a, c] = shiftObjects([
    { kind: 'nogo', id: 'N', ring: [[0, 0], [10, 0], [0, 10]] },
    { kind: 'abort', id: 'A', e: 5, n: 5, s: 100 },
    { kind: 'clearing', id: 'C', mark: { e: 1, n: 2, name: 'L' }, brg: 10, sense: 'NMT' }
  ], T);
  assert.deepEqual(g.ring, [[-1000, 500], [-990, 500], [-1000, 510]]);
  assert.deepEqual([a.e, a.n, a.s], [-995, 505, 100]);
  assert.deepEqual([c.mark.e, c.mark.n, c.brg], [-999, 502, 10]);
});
