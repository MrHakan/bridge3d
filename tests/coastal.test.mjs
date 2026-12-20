import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCoastal, coastalObjects, coastalRows, coastalTask, solveLines, specialCase, bearingTo, brgText, COASTAL_GUIDE, COASTAL_AREAS } from '../js/coastal.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

const NM = 1852, RAD = Math.PI / 180;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`);
/** Objects of a worked example: a name and a place (m east, north of her). */
const objs = (...list) => list.map(([label, e, n], id) => ({ id, label, name: label, kind: 'lighthouse', chart: '', major: true, range: 15, e, n, lit: true }));
/** No rng: the DR starts on her (its offset is the drill's, not the lines'). */
const still = () => 0;

test('cross bearings: two at right angles meet on her; three leave a cocked hat, its longest side worked by hand', () => {
  // A 1 nm north of her bears 000°, B 1.6 nm east bears 090°: the lines are x = 0 and y = 0, meeting at her, cut 90°.
  const two = solveLines([{ kind: 'bearing', e: 0, n: 2000, value: 0 }, { kind: 'bearing', e: 3000, n: 0, value: 90 }], { e: 300, n: -200 });
  near(two.e, 0, 0.01, 'e'); near(two.n, 0, 0.01, 'n');
  assert.equal(Math.round(two.cut), 90);
  assert.equal(two.hat, null, 'no hat from two lines');
  // Three: A (0, 1852) read 001° (one degree out), B (1852, 0) 090°, C 1 nm south-west 225°.
  //   A's line: x = −(1852 − y)·tan 1°; B's: y = 0; C's: y = x.
  //   A∩B (−32.33, 0); B∩C (0, 0); A∩C: x = −(1852 − x)·0.017455 → x = y = −32.90.
  //   Sides 32.33, 32.90 and √2·32.90 = 46.53 m: the cocked hat 46.5 m, 0.025 nm.
  const c = Math.SQRT1_2 * NM;
  const three = solveLines([
    { kind: 'bearing', e: 0, n: NM, value: 1 }, { kind: 'bearing', e: NM, n: 0, value: 90 }, { kind: 'bearing', e: -c, n: -c, value: 225 }
  ], { e: 0, n: 0 });
  near(three.hat * NM, 46.53, 0.1, 'the cocked hat (m)');
  // The fix inside the triangle (−32.9…0 east, −32.9…0 north, above y = x).
  assert.ok(three.e < 0 && three.e > -32.9 && three.n < 0 && three.n > three.e, `fix ${three.e}, ${three.n} in the hat`);
  assert.equal(Math.round(three.cut), 89, 'the widest cut: A and B, 1° and 90°');
  // Two of them nearly in line, a third square: the near-parallel pair's far crossing is no part of the hat.
  const skew = solveLines([
    { kind: 'bearing', e: 0, n: NM, value: 0 }, { kind: 'bearing', e: 20, n: 2 * NM, value: 0.5 }, { kind: 'bearing', e: NM, n: 0, value: 90 }
  ], { e: 0, n: 0 });
  // A∩C (0, 0), B∩C (20 − 3704·tan 0.5° = −12.3, 0): the hat 12.3 m.
  near(skew.hat * NM, 12.33, 0.05, 'the hat of the well-cut pairs');
});

test('radar ranges, and a bearing and range of one object', () => {
  // A 2 nm north, B 2 nm east, both at 2 nm: the circles meet at her (0, 0) and at (3704, 3704); from a DR near
  // her, the one at her. Their tangents there run east-west and north-south: cut 90°.
  const r = solveLines([{ kind: 'range', e: 0, n: 2 * NM, value: 2 }, { kind: 'range', e: 2 * NM, n: 0, value: 2 }], { e: 400, n: -300 });
  near(r.e, 0, 0.05, 'e'); near(r.n, 0, 0.05, 'n');
  assert.equal(Math.round(r.cut), 90);
  // One object 1 nm north: bearing 000° and 1 nm: her, the two lines square.
  const one = solveLines([{ kind: 'bearing', e: 0, n: NM, value: 0 }, { kind: 'range', e: 0, n: NM, value: 1 }], { e: 200, n: 200 });
  near(one.e, 0, 0.05, 'e'); near(one.n, 0, 0.05, 'n');
  assert.equal(Math.round(one.cut), 90);
  // Two bearings of objects nearly in line: no fix.
  assert.equal(solveLines([{ kind: 'bearing', e: 0, n: NM, value: 0 }, { kind: 'bearing', e: 10, n: 2 * NM, value: 0.3 }], { e: 0, n: 0 }), null);
});

test('a running fix: the first line run up by her DR; the angle on the bow doubled, the four-point bearing', () => {
  // She steers 000° at 10 kn: in 6 minutes 1 nm. L stands 1 nm from her second place on 060°:
  //   (0 + 1852·sin 60°, 1852 + 1852·cos 60°) = (1603.9, 2778). From her first place (0, 0) it bears
  //   atan(1603.9 / 2778) = 30.0°. Doubled: the run (1 nm) is her distance off at the second bearing.
  const L = [NM * Math.sin(60 * RAD), NM + NM * Math.cos(60 * RAD)];
  const c = createCoastal({ on: true, objects: objs(['L', ...L], ['X', 5000, 5000], ['Y', -5000, 5000]), rng: still });
  const p0 = { e: 0, n: 0 }, p1 = { e: 0, n: NM };
  near(bearingTo(0, 0, ...L), 30, 1e-9, 'the first bearing');
  c.take('bearing', 'visual', 30, 0, p0, p0, 0, 0);
  assert.equal(c.fix().why, 'One line: take another object, or the same one again later for a running fix.');
  c.take('bearing', 'visual', 60, 360, p1, p1, 0, 0);
  const f = c.fix();
  // The first line through L, run up 1 nm north, passes through her second place, as the second line does.
  near(f.e, 0, 0.5, 'e'); near(f.n, NM, 0.5, 'n');
  assert.equal(f.running, true);
  assert.equal(f.lines[0].moved, true);
  near(f.lines[0].n, L[1] + NM, 1e-9, 'the first line run up 1 nm north');
  assert.equal(f.special.kind, 'doubling');
  near(f.special.offNm, 1, 1e-9, 'the run: her distance off');
  near(f.special.trueOffNm, 1, 0.01, 'her distance off in truth');
  assert.equal(f.cut, 30);
  assert.ok(c.plot(f));
  assert.match(c.chart.fix.label, /^R FIX \d\d:\d\d$/);
  assert.ok(c.chart.lines[0].label.endsWith('(run up)') && c.chart.lines[0].moved);
  // Bow and beam: L 1 nm abeam of her second place, (1852, 1852); 045° from (0, 0), 090° from (0, 1852).
  const sp = specialCase(45, 90, 1);
  assert.equal(sp.kind, 'four-point');
  assert.equal(specialCase(30, 61, 1).kind, 'doubling', 'within 2°');
  assert.equal(specialCase(30, 64, 1), null);
});

test('naming: the objects near the line from her DR, a wrong one gives a wrong line', () => {
  // A 1 nm north (000°), B 1 nm on 008°, C 1 nm east. Her DR on her.
  const c = createCoastal({ on: true, objects: objs(['A', 0, NM], ['B', NM * Math.sin(8 * RAD), NM * Math.cos(8 * RAD)], ['C', NM, 0]), rng: still });
  const p = { e: 0, n: 0 };
  const x = c.take('bearing', 'visual', 0, 10, p, p, 0);
  assert.equal(c.unnamed, x);
  assert.deepEqual(c.candidates(x, p).map((o) => o.label), ['A', 'B'], 'within 15° of 000°, nearest the line first');
  c.name(x, 1);
  assert.equal(x.right, false, 'B taken for A');
  assert.equal(c.unnamed, null);
  c.take('bearing', 'visual', 90, 20, p, p, 0, 2);
  const f = c.fix();
  // B's line on 000° runs 1852·sin 8° = 258 m east of her: the fix there.
  near(f.e, NM * Math.sin(8 * RAD), 0.5, 'the wrong line');
  near(f.offNm, 0.14, 0.005, 'off by B\'s offset');
  // Range candidates: by the range from the DR.
  const r = c.take('range', 'radar', 1.0, 30, p, p, 0);
  assert.equal(c.candidates(r, p).length, 3);
  c.discard(r);
  assert.equal(c.unnamed, null);
  assert.equal(c.words(x), '00:00 B 000.0° by eye');
});

test('debrief rows: the interval, the cut, the cocked hat, each fix\'s error, the objects, the running fix', () => {
  // She makes 1 m/s north from A's south; D stands north-east of her for the running fix.
  const c = createCoastal({ on: true, objects: objs(['A', 0, NM], ['B', NM, 0], ['C', -NM, -NM], ['D', 600, 1300]), rng: still, utc0: 9.5 * 3600 });
  assert.ok(coastalRows(c, { time: 100 }).every((r) => r.pass === null), 'nothing yet, early on');
  const pos = (t) => ({ e: 0, n: t });
  const at = (t) => {
    const p = pos(t);
    for (const id of [0, 1, 2]) c.visual(id, t, p, p, 0);
    const f = c.fix();
    assert.ok(!f.why, f.why);
    c.plot(f);
  };
  at(300); at(600);
  let rows = Object.fromEntries(coastalRows(c, { time: 900 }).map((r) => [r.id, r]));
  assert.equal(rows['coastal-interval'].pass, true);
  assert.equal(rows['coastal-interval'].value, '2 fixes; the longest without one 05:00');
  assert.equal(rows['coastal-cut'].pass, true);
  assert.equal(rows['coastal-hat'].pass, true);
  assert.match(rows['coastal-fix'].value, /^09:35 0\.0\d nm off, 09:40 0\.0\d nm off$/);
  assert.equal(rows['coastal-fix'].pass, true);
  assert.equal(rows['coastal-objects'].value, '6 of 6 right');
  assert.equal(rows['coastal-running'].pass, null, 'none yet');
  // Seven minutes on without one: late.
  rows = Object.fromEntries(coastalRows(c, { time: 1020 }).map((r) => [r.id, r]));
  assert.equal(rows['coastal-interval'].pass, false);
  assert.equal(rows['coastal-interval'].at, 600);
  // A running fix of D (045° from 700 m north of the start, 063.4° from 1000 m): a wrong name; the run over.
  c.visual(3, 700, pos(700), pos(700), 0);
  c.take('bearing', 'visual', bearingTo(...Object.values(pos(1000)), 0, NM), 1000, pos(1000), pos(1000), 0, 1);
  rows = Object.fromEntries(coastalRows(c, { time: 1100, over: true }).map((r) => [r.id, r]));
  assert.equal(rows['coastal-objects'].pass, false);
  assert.match(rows['coastal-objects'].value, /^7 of 8 right; 09:46 000\.0° was not B$/);
  assert.equal(rows['coastal-running'].pass, false);
  c.obs.at(-1).dropped = true;
  c.visual(3, 1000, pos(1000), pos(1000), 0);
  const f = c.fix();
  assert.equal(f.running, true);
  c.plot(f);
  rows = Object.fromEntries(coastalRows(c, { time: 1100, over: true }).map((r) => [r.id, r]));
  assert.equal(rows['coastal-running'].pass, true);
  assert.match(rows['coastal-running'].value, /^09:46, 0\.\d\d nm off$/);
  assert.equal(rows['coastal-interval'].pass, false, 'the gap from 09:40 to 09:46 was over 6 minutes');
  assert.equal(coastalRows(createCoastal({ on: false })).length, 0);
});

test('the chart\'s objects: a landmark on a light is one, unnamed lights by their character, a name twice numbered', () => {
  const o = coastalObjects({
    lights: [{ name: null, chart: 'Fl G 3s', e: 0, n: 0, range: 3 }, { name: null, chart: 'Fl G 3s', e: 900, n: 0 }, { name: 'Kap', chart: 'Fl W 5s', e: 5000, n: 0, major: true, range: 15 }],
    landmarks: [{ kind: 'lighthouse', name: 'Kap Feneri', e: 5050, n: 40 }, { kind: 'tower', name: 'Tower', e: 9000, n: 0 }]
  });
  assert.deepEqual(o.map((x) => x.label), ['Fl G 3s light', 'Fl G 3s light (2)', 'Kap', 'Tower']);
  assert.equal(o[2].kind, 'lighthouse');
  assert.equal(o[3].lit, false);
  // In sight: by day the tower (a landmark) far off, the small lights' structures near; at night only lights.
  const c = createCoastal({ on: true, objects: o, rng: still });
  assert.deepEqual(c.inSight(0, -100).map((x) => x.obj.label), ['Fl G 3s light', 'Fl G 3s light (2)', 'Kap', 'Tower']);
  c.night = true;
  assert.deepEqual(c.inSight(0, -100).map((x) => x.obj.label), ['Fl G 3s light', 'Fl G 3s light (2)', 'Kap'], 'unlit, the tower is not seen; the second light within 5 nm');
  assert.deepEqual(c.inSight(0, -100, { visNm: 1 }).map((x) => x.obj.label), ['Fl G 3s light', 'Fl G 3s light (2)'], 'inside the visibility');
  assert.equal(brgText(359.96), '000.0°');
});

test('in a run: the GNSS lost, three bearings in sight fix her, the plot puts the DR on her; one drill a run', () => {
  const area = load('istanbul');
  assert.ok(COASTAL_AREAS.includes('istanbul') && !COASTAL_AREAS.includes('med'));
  const s = createSession(area, { seed: 3, coastal: 'drill' });
  const c = s.coastal;
  assert.ok(c.on);
  assert.equal(s.faults.dr, true, 'the ECDIS on dead reckoning');
  const off = Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n) / NM;
  near(off, c.drOff.nm, 0.01, 'the DR out at the start');
  for (let i = 0; i < 60 * 4; i++) s.step();
  const p = { e: s.own.e, n: s.own.n }, dr = { e: s.faults.fix[0], n: s.faults.fix[1] };
  const seen = c.inSight(p.e, p.n, { visNm: s.vis.nm });
  assert.ok(seen.length >= 3, `${seen.length} in sight`);
  // Three spread in bearing.
  const picks = [seen[0]];
  for (const v of seen) if (picks.length < 3 && picks.every((q) => { const d = Math.abs(((q.brg - v.brg) % 180 + 180) % 180); return Math.min(d, 180 - d) > 40; })) picks.push(v);
  assert.equal(picks.length, 3, 'three objects 40° apart');
  for (const v of picks) c.visual(v.obj.id, s.time, p, dr, s.own.heading);
  const f = c.fix();
  assert.ok(!f.why, f.why);
  assert.ok(f.offNm <= COASTAL_GUIDE.fixNm && f.hat < COASTAL_GUIDE.hatNm, `fix ${f.offNm} nm off, hat ${f.hat}`);
  c.plot(f);
  s.faults.setFix(f.e, f.n);
  assert.ok(Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n) / NM < 0.1, 'the DR on her');
  const rows = assess(s).rows ?? assess(s);
  assert.equal(rows.find((r) => r.id === 'coastal-fix')?.pass, true);
  assert.equal(rows.find((r) => r.id === 'coastal-hat')?.pass, true);
  assert.match(JSON.stringify(briefing(s)), /The GNSS is lost: the ECDIS is on dead reckoning/);
  assert.match(coastalTask(c), /every 6 minutes/);
  // One drill a run, not on a chart without its lights in sight, nor in a familiarisation.
  assert.equal(createSession(area, { seed: 3, coastal: 'drill', identify: 'on' }).coastal.on, false);
  assert.equal(createSession(area, { seed: 3, coastal: 'drill', celestial: 'stars' }).coastal.on, false);
  assert.equal(createSession(area, { seed: 3, coastal: 'drill', emsteer: 'drill' }).coastal.on, false);
  assert.equal(createSession(area, { seed: 3, coastal: 'drill', familiarise: true }).coastal.on, false);
  assert.equal(createSession(area, { seed: 3 }).coastal.on, false);
  assert.equal(createSession(area, { seed: 3 }).faults.dr, false, 'the GNSS on without the drill');
});
