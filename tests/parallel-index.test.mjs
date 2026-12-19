// Parallel indexing (js/pindex.js): the cross-index range from a leg and a reference, the line's offset
// as she sails, the wheel-over mark, AUTO's lines on the strait passages, the drill and its debrief rows,
// and a run with the drill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { buildRoute, laneRoute } from '../js/route.js';
import { assess, briefing } from '../js/exercise.js';
import {
  crossIndex, indexLine, indexReading, offsetFrom, radarLine, radarPlan, legAt, legFor, lineMatches, autoIndexLines,
  indexReferences, reindex, shiftIndex, createPindexDrill, pindexRows, pindexTask, PINDEX_GUIDE, PINDEX_AREAS, PINDEX_DRILL_AREAS
} from '../js/pindex.js';

const NM = 1852;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`);

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const recorder = () => { const events = []; return { events, event: (t, kind, text) => events.push({ t, kind, text }) }; };

/*
 * The worked plan. WP1 (0, 0) to WP2 (0, 5556): 3 NM due north, 000°. Then 2 NM due east to WP3 (3704, 5556),
 * 090°: a 90° turn to starboard on the route's 400 m radius, so the wheel-over is 400·tan(45°) = 400 m before
 * WP2, at (0, 5156). The reference, a light, is at (926, 4630): 0.5 NM east of the first leg, 2.5 NM up it.
 *
 *   Cross-index range: the perpendicular from the light to the track. The track is the line e = 0, so the
 *   CIR is its east, 926 m = 0.50 NM, to starboard (+). Along the leg it is abeam 4630 m from WP1.
 *   The index line: parallel to 000° through the light, e = 926, from abeam WP1 to abeam WP2.
 *   Wheel-over mark: at the wheel-over (0, 5156) the light is 5156 − 4630 = 526 m abaft her beam, so the
 *   mark lies 526 m astern of her along the line (−526). Its range there: √(926² + 526²) = √(857 476 +
 *   276 676) = √1 134 152 = 1065 m = 0.575 NM; its bearing 180° − atan(926 / 526) = 180° − 60.4° = 119.6°.
 *   Off the track: with her 50 m to port of it at (−50, 1000), the light's offset from the line through her
 *   on 000° is 926 + 50 = 976 m: the echo 50 m outside its line to starboard, she 50 m to port of the track.
 */
const WPS = [{ e: 0, n: 0, name: 'WP1' }, { e: 0, n: 3 * NM, name: 'WP2' }, { e: 2 * NM, n: 3 * NM, name: 'WP3' }];
const LIGHT = { e: 926, n: 4630, name: 'Test Light', kind: 'light' };

test('the cross-index range from a leg and a reference, worked by hand', () => {
  const route = buildRoute(WPS);
  const x = crossIndex(route, 0, LIGHT);
  near(x.offset, 926, 1e-6, 'CIR (+ starboard)');
  near(x.along, 4630, 1e-6, 'abeam along the leg');
  const o = indexLine(route, 0, LIGHT);
  assert.equal(o.kind, 'pindex');
  near(o.cir / NM, 0.5, 0.001, 'CIR in NM');
  near(o.course, 0, 1e-9, 'parallel to the leg');
  // The line runs through the light, parallel to the track, abreast of the leg's ends.
  near(o.line.a.e, 926, 1e-6, 'line start e'); near(o.line.a.n, 0, 1e-6, 'line start n');
  near(o.line.b.e, 926, 1e-6, 'line end e'); near(o.line.b.n, 3 * NM, 1e-6, 'line end n');
  near(o.abeam.e, 0, 1e-6, 'foot e'); near(o.abeam.n, 4630, 1e-6, 'foot n');
  // On the second leg (090°) the light is 5556 − 4630 = 926 m south of the track, to starboard, and abeam
  // 926 m from WP2.
  const y = crossIndex(route, 1, LIGHT);
  near(y.offset, 3 * NM - 4630, 1e-6, 'leg 2 CIR to starboard');
  near(y.along, 926, 1e-6, 'leg 2 along');
  // The radar's line: its bearing and offset, and the mark.
  const r = radarLine(o);
  assert.equal(r.bearing, 0);
  near(r.offset, 926, 1e-6, 'radar offset');
  near(r.mark, -526, 0.5, 'mark');
});

test('the wheel-over mark: where the echo stands when she is at the wheel-over', () => {
  const route = buildRoute(WPS);
  const o = indexLine(route, 0, LIGHT);
  near(route.turns[0].wo, 400, 1e-6, 'wheel-over distance');
  near(o.wo.e, 0, 1e-6, 'WOP e'); near(o.wo.n, 5156, 1e-6, 'WOP n');
  near(o.wo.ahead, -526, 1e-6, 'abaft her beam');
  near(o.wo.range, 1065, 0.5, 'range at the wheel-over');
  near(o.wo.bearing, 119.6, 0.05, 'bearing at the wheel-over');
  assert.ok(o.wo.big);
  // At the wheel-over the echo is on the mark (toMark 0); 100 m before, 100 m short of it.
  near(indexReading(o, 0, 5156).toMark, 0, 1e-6, 'on the mark');
  near(indexReading(o, 0, 5056).toMark, 100, 1e-6, 'short of the mark');
  // The last leg has no turn: no mark.
  assert.equal(indexLine(route, 1, { e: 3000, n: 4000 }).wo, null);
});

test('the line\'s offset as she sails: on the line, off it, and the radar\'s own sum', async () => {
  const route = buildRoute(WPS);
  const o = indexLine(route, 0, LIGHT);
  // On the track the echo runs down its line: the same offset all along.
  for (const n of [0, 1500, 3000, 4630, 5000]) {
    const r = indexReading(o, 0, n);
    near(r.measured, 926, 1e-6, `measured at ${n}`);
    near(r.dev, 0, 1e-6, 'no deviation');
  }
  // 50 m to port: the echo 50 m outside the line, her cross-track error −50 m.
  const off = indexReading(o, -50, 1000);
  near(off.measured, 976, 1e-6, 'measured');
  near(off.dev, 50, 1e-6, 'deviation');
  near(off.xte, -50, 1e-6, 'XTE');
  // 80 m to starboard: the echo inside its line.
  near(indexReading(o, 80, 2000).xte, 80, 1e-6, 'XTE to starboard');
  // The same sum as the radar's (js/radar.js piOffsetThrough), on any bearing.
  const { piOffsetThrough } = await import('../js/radar.js');
  for (const [de, dn, b] of [[926, 3630, 0], [-300, 1200, 47.5], [1500, -800, 231]]) {
    near(offsetFrom(de, dn, b), piOffsetThrough(de, dn, b), 1e-9, `offset ${de},${dn} on ${b}`);
  }
  // The radar's line matches the plan within the guide.
  assert.ok(lineMatches({ on: true, bearing: 0.5, offset: 926 + 50 }, o));
  assert.ok(!lineMatches({ on: true, bearing: 2, offset: 926 }, o));
  assert.ok(!lineMatches({ on: true, bearing: 0, offset: -926 }, o));
  assert.ok(!lineMatches({ on: false, bearing: 0, offset: 926 }, o));
});

test('the leg for the radar\'s planned lines steps on at the wheel-over; the next leg\'s lines are on before it', () => {
  const route = buildRoute(WPS);
  assert.equal(legAt(route, 0, 100), 0);
  assert.equal(legAt(route, 0, 5100, 0), 0);
  assert.equal(legAt(route, 0, 5160, 0), 1);
  assert.equal(legAt(route, 1500, 5556, null), 1);
  const lines = [indexLine(route, 0, LIGHT, { id: 'PI1' }), indexLine(route, 1, { e: 2000, n: 4800, name: 'B' }, { id: 'PI2' })];
  const plan = radarPlan(lines, 0);
  assert.deepEqual(plan.map((l) => l.id), ['PI1', 'PI2']);
  assert.deepEqual(radarPlan(lines, 1).map((l) => l.id), ['PI2']);
  // A hand-placed reference indexes the leg it is abeam of.
  assert.equal(legFor(route, LIGHT), 0);
  assert.equal(legFor(route, { e: 2500, n: 6000 }), 1);
  // Moved with the frame and drawn again on the moved route: the same line.
  const T = { e: (e) => e - 1000, n: (n) => n + 500 };
  const moved = buildRoute(WPS.map((w) => ({ ...w, e: T.e(w.e), n: T.n(w.n) })));
  const again = reindex(moved, shiftIndex(lines[0], T));
  near(again.offset, lines[0].offset, 1e-6, 'CIR kept');
  near(again.wo.e, T.e(lines[0].wo.e), 1e-6, 'WOP moved');
});

test('AUTO on the strait passages: one reference abeam each leg, fixed and conspicuous, inside the guide', () => {
  const counts = {};
  for (const id of PINDEX_AREAS) {
    const area = load(id);
    const s = createSession(area, { density: 'light', seed: 3 });
    const route = laneRoute(area, s.own, { direction: s.scenario.routeDirection ?? 'north' });
    const refs = indexReferences(area.chart);
    // No buoys among the references: they are not fixed.
    for (const r of refs) assert.ok(['light', 'beacon', 'racon'].includes(r.kind));
    const lines = autoIndexLines(route, refs);
    counts[id] = `${lines.length}/${route.legs.length}`;
    for (const o of lines) {
      assert.ok(o.cir >= PINDEX_GUIDE.minCirNm * NM - 1e-6 && o.cir <= PINDEX_GUIDE.maxCirNm * NM + 1e-6, `${id} ${o.id} CIR ${o.cir}`);
      near(o.course, route.legs[o.leg].course, 1e-9, 'parallel');
      // The reference lies on its line.
      near(indexReading(o, o.abeam.e, o.abeam.n).dev, 0, 1e-6, 'through the reference');
    }
    if (PINDEX_DRILL_AREAS.includes(id)) assert.ok(lines.length >= 0.6 * route.legs.length, `${id}: ${counts[id]} legs indexed`);
  }
  // Singapore's racons are taken where they lie abeam.
  const sg = load('singapore'), ss = createSession(sg, { density: 'light', seed: 3 });
  const sgLines = autoIndexLines(laneRoute(sg, ss.own, { direction: ss.scenario.routeDirection ?? 'north' }), indexReferences(sg.chart));
  assert.ok(sgLines.some((o) => o.ref.kind === 'racon'), JSON.stringify(counts));
});

/** The drill on the worked plan, with a scene reduced to what it reads: her position, head and rudder. */
function sail(d, { xte = () => 0, rudderAt = 5156, rudder = 15, setRadar = true, until = 5556 + 1500, speed = 6 } = {}) {
  const own = { e: 0, n: 0, heading: 0, rudder: 0 };
  const s = { own };
  if (setRadar) d.seeRadar({ on: true, lines: radarPlan(d.plan.lines, 0).map((l) => ({ on: true, ...l })) });
  let t = 0, n = 0, e = 0, turned = false;
  while (t < 3600) {
    t += 0.5;
    if (!turned) {
      n += speed * 0.5;
      e = xte(n);
      own.rudder = n >= rudderAt ? rudder : 0;
      if (n >= 5556) turned = true;
      own.e = e; own.n = n; own.heading = 0;
    } else {
      // Round the turn at once, then east along leg 2.
      own.heading = 90; own.rudder = 0;
      own.e += speed * 0.5; own.n = 5556;
      if (own.e > until - 5556) break;
    }
    d.step(t, s);
  }
  return { t, own };
}

test('the drill: off the line, the wheel-over at its mark, the lines set, the deviation asked for and said', () => {
  const route = buildRoute(WPS);
  const lines = [indexLine(route, 0, LIGHT, { id: 'PI1' }), indexLine(route, 1, { e: 2000, n: 4800, name: 'B' }, { id: 'PI2' })];
  const rec = recorder();
  const d = createPindexDrill({ on: true, route, lines, record: rec });
  assert.ok(d.on);
  assert.match(pindexTask(d), /index lines/);
  // 120 m to port for the middle mile of the first leg (the leg's limit is 110 m), else on the track; the
  // wheel over 30 m after the wheel-over position.
  const { own } = sail(d, { xte: (n) => (n > 1500 && n < 3352 ? -120 : 0), rudderAt: 5186 });
  const L0 = d.legs[0];
  near(L0.max, 120, 1e-6, 'largest XTE');
  assert.equal(L0.xte, -120);
  // Off the line 1852 m of 5156 m at 6 m/s: about 309 s.
  near(L0.offS, (3352 - 1500) / 6, 2, 'time off the line');
  assert.ok(L0.set && L0.set.at <= 1, 'the first leg\'s lines set at the start');
  near(L0.wo.dM, 30, 3.5, 'wheel-over 30 m late');
  // The next leg began with its line already on the radar.
  assert.ok(d.legs[1].set, 'the second leg\'s line was on before it began');
  // The master asked: the question waits; answered right by the index.
  assert.ok(rec.events.some((e) => /cross-index deviation/.test(e.text)), 'the master asked');
  const rows = pindexRows(d, { over: true });
  const row = (id) => rows.find((r) => r.id === id);
  assert.equal(row('pindex-xte').pass, false, row('pindex-xte').value);
  assert.match(row('pindex-xte').value, /120 m on leg 1 \(limit 110 m\), 0\.06 NM to port/);
  assert.equal(row('pindex-wo').pass, true, row('pindex-wo').value);
  assert.match(row('pindex-wo').value, /WP2 30 m late|WP2 3\d m late|WP2 2\d m late/);
  assert.equal(row('pindex-set').pass, true);
  assert.equal(row('pindex-off').pass, false, row('pindex-off').value);
  // An answer: the question is put again with her on the second leg, and she says it.
  const d2 = createPindexDrill({ on: true, route, lines, record: recorder(), guide: { ...PINDEX_GUIDE, askFirstS: 60 } });
  d2.seeRadar({ on: true, lines: radarPlan(lines, 0).map((l) => ({ on: true, ...l })) });
  const s2 = { own: { e: -40, n: 0, heading: 0, rudder: 0 } };
  for (let t = 0.5; t <= 70; t += 0.5) { s2.own.n += 3; d2.step(t, s2); }
  assert.ok(d2.ask, 'asked after a minute');
  assert.equal(d2.callOut(70, s2.own, 0.06, 'stbd').call.ok, false, 'the wrong side');
  for (let t = 70.5; t <= 400; t += 0.5) { s2.own.n += 3; d2.step(t, s2); }
  const r = d2.callOut(400, s2.own, 0.02, 'port');
  assert.ok(r.call.ok, r.why);
  assert.match(r.why, /0\.02 NM to port/);
  const rows2 = pindexRows(d2);
  assert.match(rows2.find((x) => x.id === 'pindex-call').value, /1 of 2 right/);
  // Never answered: missed when the guide's time is up.
  for (let t = 400.5; t <= 400 + PINDEX_GUIDE.askEveryS + PINDEX_GUIDE.answerS + 5; t += 0.5) { s2.own.n += 3; d2.step(t, s2); }
  assert.ok(d2.calls.some((c) => c.missed) || d2.ask, 'asked again');
  // Lines never set and no wheel put over: those rows fail.
  const d3 = createPindexDrill({ on: true, route, lines, record: recorder() });
  sail(d3, { setRadar: false, rudder: 0 });
  const rows3 = pindexRows(d3, { over: true });
  assert.equal(rows3.find((x) => x.id === 'pindex-set').pass, false);
  assert.equal(rows3.find((x) => x.id === 'pindex-wo').pass, false);
  assert.match(rows3.find((x) => x.id === 'pindex-wo').value, /not seen/);
  // Off: no rows.
  assert.deepEqual(pindexRows(createPindexDrill({ on: false })), []);
  void own;
});

test('in a run: the GNSS lost, the plan\'s lines, one drill a run, in the briefing and the debrief', () => {
  const area = load('istanbul');
  const s = createSession(area, { seed: 7, density: 'light', pindex: 'drill' });
  assert.ok(s.pindex.on);
  assert.equal(s.faults.gnss, 'lost');
  assert.ok(s.pindex.plan.lines.length >= 8, `${s.pindex.plan.lines.length} lines`);
  assert.match(JSON.stringify(briefing(s)), /parallel indexing/);
  // The radar set from the plan at the start: the first leg's lines count as set.
  s.step();
  const k = s.pindex.first;
  assert.equal(k, legAt(s.pindex.plan.route, s.own.e, s.own.n, null), 'her leg at the start');
  s.pindex.seeRadar({ on: true, lines: radarPlan(s.pindex.plan.lines, k).map((l) => ({ on: true, ...l })) });
  for (let i = 0; i < 4 * 120; i++) s.step();
  assert.ok(s.pindex.legs[k].onS > 60, `${s.pindex.legs[k].onS} s measured`);
  assert.ok(s.pindex.legs[k].set);
  const rows = assess(s).rows ?? assess(s);
  for (const id of ['pindex-xte', 'pindex-off', 'pindex-wo', 'pindex-set', 'pindex-call']) assert.ok(rows.some((r) => r.id === id), id);
  // One drill a run, and only on the passages it runs in, solo.
  assert.equal(createSession(area, { seed: 7, pindex: 'drill', identify: 'on' }).pindex.on, false);
  assert.equal(createSession(area, { seed: 7, pindex: 'drill', handover: 'on' }).pindex.on, false);
  assert.equal(createSession(area, { seed: 7, pindex: 'drill', emsteer: 'drill' }).pindex.on, false);
  assert.equal(createSession(area, { seed: 7, pindex: 'drill', familiarise: true }).pindex.on, false);
  assert.equal(createSession(load('dover'), { seed: 7, pindex: 'drill' }).pindex.on, false);
  const plain = createSession(area, { seed: 7 });
  assert.equal(plain.pindex.on, false);
  assert.notEqual(plain.faults.gnss, 'lost');
  assert.equal((assess(plain).rows ?? assess(plain)).some((r) => r.id.startsWith('pindex')), false);
});
