import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_OBJECTS, SAR_GUIDE, leewayKn, leewayDirections, driftDatum, probableError, searchArea, TRACK_SPACING, weatherFactor, trackSpacing, expandingSquare, sectorSearch, parallelSweep, patternRoute, planSearch, SAR_PATTERNS, splitArea, assignSearch } from '../js/sar.js';

// The sim's knot (js/colreg/sim-core.js), to 6 places: worked figures agree to 1e-5.
const NM = 1852, KN = 0.514444;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('SAR leeway: the tables\' worked case, a person in the water in 20 kn is 0.29 kn', () => {
  // AMSA NATSAR Manual 3.5.50: Lw = 0.011 × 20 + 0.07 = 0.29 kt.
  near(leewayKn('piw', 20), 0.29, 1e-9, 'PIW');
  near(leewayKn('raft', 20), 0.042 * 20 + 0.03, 1e-9, 'liferaft');
  // A negative modifier in light air leaves her where she is, not drifting up wind.
  assert.equal(leewayKn('capsule', 1), 0);
  // A drogue slows a raft; deep ballast and a drogue slower still.
  assert.ok(leewayKn('raft', 25) > leewayKn('raft-drogue', 25) && leewayKn('raft-drogue', 25) > leewayKn('raft-ballast-drogue', 25));
  for (const [id, o] of Object.entries(SEARCH_OBJECTS)) assert.ok(o.label && o.div > 0 && o.div <= 48 && o.m > 0, id);
  assert.throws(() => leewayKn('dinghy', 10), /unknown search object/);
  assert.deepEqual(leewayDirections('piw', 270), { down: 90, left: 60, right: 120 });
  assert.deepEqual(leewayDirections('raft', 10), { down: 190, left: 162, right: 218 });
});

test('SAR datum: a person in the water 3 h in 20 kn from the west, no current, worked by hand', () => {
  const d = driftDatum({ lkp: { e: 1000, n: 2000 }, hours: 3, object: 'piw', windKn: 20, windFrom: 270 });
  // 0.29 kn × 3 h = 0.87 NM, on 060° and 120°.
  const s = 0.87 * NM;
  near(d.left.e, 1000 + s * Math.sin(Math.PI / 3), 0.01, 'left e');
  near(d.left.n, 2000 + s * Math.cos(Math.PI / 3), 0.01, 'left n');
  near(d.right.n, 2000 - s * Math.cos(Math.PI / 3), 0.01, 'right n');
  near(d.datum.e, 1000 + s * Math.sin(Math.PI / 3), 0.01, 'datum e');
  near(d.datum.n, 2000, 0.01, 'datum n');
  near(d.driftNm, 0.87, 1e-5, 'drift');
  near(d.divergenceNm, 0.87, 1e-5, 'divergence (an equilateral triangle)');
  // De = 0.3 × 0.87 = 0.261; E = √(0.261² + 0.1² + 0.1²) = 0.2968.
  near(probableError(d), Math.sqrt(0.261 ** 2 + 0.02), 1e-5, 'E');
  near(probableError({ ...d, cf: SAR_GUIDE.cfKnown }), Math.sqrt((0.125 * 0.87) ** 2 + 0.02), 1e-5, 'E, drift well known');
  // The area: E either side of the two datums along the line between them (due south), 2E wide.
  const E = probableError(d), a = searchArea(d);
  near(a.axis, 180, 1e-6, 'axis');
  near(a.lengthNm, 0.87 + 2 * E, 1e-5, 'length');
  near(a.widthNm, 2 * E, 1e-6, 'width');
  assert.equal(a.corners.length, 4);
  const side = (i, j) => Math.hypot(a.corners[j].e - a.corners[i].e, a.corners[j].n - a.corners[i].n) / NM;
  near(side(0, 1), a.lengthNm, 1e-6, 'side 1');
  near(side(1, 2), a.widthNm, 1e-6, 'side 2');
});

test('SAR datum: a liferaft in a 1 kn south-going stream and 20 kn from the north, 2 h', () => {
  const current = () => [0, -1 * KN];
  const d = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current });
  // Leeway 0.87 kn on 152° and 208°, plus the stream: each datum 2 h of the vector sum.
  const lw = 0.87, a = 28 * Math.PI / 180;
  const ve = lw * Math.sin(a), vn = -1 - lw * Math.cos(a);
  near(d.right.e, -ve * 2 * NM, 0.05, 'right e');
  near(d.left.e, ve * 2 * NM, 0.05, 'left e');
  near(d.datum.n, vn * 2 * NM, 0.05, 'datum n');
  near(d.driftNm, 2 * Math.hypot(ve, vn), 1e-5, 'drift');
  // A stream that changes along her way: twice as strong 1 NM south of the LKP, she goes further.
  const shear = (e, n) => [0, -KN * (1 + Math.min(1, Math.max(0, -n / NM)))];
  const s = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current: shear });
  assert.ok(s.datum.n < d.datum.n - 0.5 * NM, `${s.datum.n} vs ${d.datum.n}`);
  // Steps of 5 min and of 1 min agree within a few metres.
  const f = driftDatum({ lkp: { e: 0, n: 0 }, hours: 2, object: 'raft', windKn: 20, windFrom: 0, current: shear, stepH: 1 / 60 });
  near(f.datum.n, s.datum.n, 5, 'step size');
});

const brg = (a, b) => ((Math.atan2(b.e - a.e, b.n - a.n) * 180 / Math.PI) + 360) % 360;
const dist = (a, b) => Math.hypot(b.e - a.e, b.n - a.n);
const turn = (c0, c1) => ((c1 - c0 + 540) % 360) - 180;

test('SAR track spacing: IAMSAR Vol. III merchant table, between its columns, corrected for the weather', () => {
  // Every object has a row, and every row a figure for each visibility.
  for (const [id, o] of Object.entries(SEARCH_OBJECTS)) assert.equal(TRACK_SPACING[o.sweep]?.length, TRACK_SPACING.vis.length, id);
  // The table: a person in the water in 10 NM, 0.6 NM; a 4-person raft in 5 NM, 3.2 NM.
  assert.deepEqual(trackSpacing('piw', { visNm: 10 }), { S: 0.6, Su: 0.6, fw: 1 });
  assert.equal(trackSpacing('raft', { visNm: 5 }).Su, 3.2);
  // Between the columns in proportion; past 20 NM the last; under 3 NM in proportion to the visibility.
  near(trackSpacing('raft', { visNm: 4 }).Su, 2.75, 1e-12, '4 NM');
  assert.equal(trackSpacing('fishing', { visNm: 30 }).Su, 11.6);
  near(trackSpacing('piw', { visNm: 1.5 }).Su, 0.2, 1e-12, '1.5 NM');
  // f_w: the worse of the wind and the sea; a person in the water loses more.
  assert.equal(weatherFactor('piw', { windKn: 10, seaM: 0.5 }), 1);
  assert.equal(weatherFactor('piw', { windKn: 20 }), 0.5);
  assert.equal(weatherFactor('piw', { windKn: 5, seaM: 2 }), 0.25);
  assert.equal(weatherFactor('raft', { windKn: 20 }), 0.9);
  assert.equal(weatherFactor('raft', { windKn: 30 }), 0.6);
  near(trackSpacing('piw', { visNm: 10, windKn: 20 }).S, 0.3, 1e-12, 'S = Su × fw');
  assert.throws(() => trackSpacing('dinghy'), /unknown search object/);
});

test('SAR patterns: expanding square S, S, 2S, 2S…, sector three triangles, parallel sweep across the area', () => {
  const datum = { e: 1000, n: -500 }, S = 0.5 * NM;
  // SS: from the datum, legs S, S, 2S, 2S, 3S, 3S, each a 90° turn to starboard, the first into the wind.
  const ss = expandingSquare({ datum, spacingM: S, firstCourse: 315, radiusM: 1.5 * S });
  assert.equal(ss[0].name, 'CSP');
  assert.deepEqual(ss[0], { ...datum, name: 'CSP' });
  assert.equal(ss.length - 1, 6);
  for (let k = 1; k < ss.length; k++) near(dist(ss[k - 1], ss[k]), Math.ceil(k / 2) * S, 1e-6, `leg ${k}`);
  near(brg(ss[0], ss[1]), 315, 1e-6, 'first leg');
  for (let k = 2; k < ss.length; k++) near(turn(brg(ss[k - 2], ss[k - 1]), brg(ss[k - 1], ss[k])), 90, 1e-6, `turn ${k}`);
  // Out to the radius every way.
  const ext = (f) => Math.max(...ss.map(f));
  assert.ok(ext((p) => Math.abs(p.e - datum.e)) >= 1.5 * S - 1 && ext((p) => Math.abs(p.n - datum.n)) >= 1.5 * S - 1);
  // VS: nine legs of the radius, turns of 120° to starboard, through the datum three times.
  const R = 2 * NM, vs = sectorSearch({ datum, radiusM: R, firstCourse: 90 });
  assert.equal(vs.length, 10);
  for (let k = 1; k < vs.length; k++) near(dist(vs[k - 1], vs[k]), R, 1e-6, `VS leg ${k}`);
  for (const k of [0, 3, 6, 9]) near(dist(vs[k], datum), 0, 1e-6, `datum ${k}`);
  near(brg(vs[0], vs[1]), 90, 1e-6, 'VS first leg');
  // At the triangles' corners, 120° to starboard; through the datum, straight on.
  for (let k = 2; k < vs.length; k++) near(turn(brg(vs[k - 2], vs[k - 1]), brg(vs[k - 1], vs[k])), k % 3 === 1 ? 0 : 120, 1e-6, `VS turn ${k}`);
  // A second search turned 30°.
  near(brg(datum, sectorSearch({ datum, radiusM: R, firstCourse: 90, second: true })[1]), 120, 1e-6, 'second');
  // PS: a 6 × 2 NM area; tracks a track space apart along the long side, the CSP S/2 in from the corner nearest her.
  const area = { centre: datum, axis: 45, lengthNm: 6, widthNm: 2, corners: [] };
  const from = { e: datum.e - 5 * NM, n: datum.n - 5 * NM };
  const ps = parallelSweep({ area, spacingM: S, from });
  assert.equal(ps.length, 8, 'four tracks across 2 NM at 0.5 NM');
  const local = (p) => { const de = p.e - datum.e, dn = p.n - datum.n, u = Math.sin(Math.PI / 4), v = Math.cos(Math.PI / 4); return [de * u + dn * v, de * v - dn * u]; };
  const [a0, b0] = local(ps[0]);
  near(a0, -(3 * NM - S / 2), 1e-6, 'CSP along');
  near(Math.abs(b0), NM - S / 2, 1e-6, 'CSP across');
  for (let i = 0; i < 4; i++) {
    const [aa, ba] = local(ps[2 * i]), [ab, bb] = local(ps[2 * i + 1]);
    near(ba, bb, 1e-6, `track ${i} along the long side`);
    near(Math.abs(aa - ab), 6 * NM - S, 1e-6, `track ${i} length`);
    if (i) near(Math.abs(ba - local(ps[2 * i - 1])[1]), S, 1e-6, `track ${i} spacing`);
  }
  // Every waypoint inside the area.
  for (const p of ps) { const [a, b] = local(p); assert.ok(Math.abs(a) <= 3 * NM + 1e-6 && Math.abs(b) <= NM + 1e-6); }
  // As a route: its turns and cross-track limit sized to the track space, the legs as laid.
  const r = patternRoute(ss, { name: 'SS', spacingM: S });
  assert.equal(r.waypoints.length, ss.length);
  assert.ok(r.waypoints.every((w) => w.radiusM <= S / 3 + 1e-9 && w.xtdM <= S / 4 + 1e-9));
  assert.ok(r.length > 0.9 * 12 * S && r.length <= 12 * S + 1e-6, `${r.length}`);
});

test('SAR plan: datum, error, area, spacing and the pattern worked together; SS from the datum into the wind', () => {
  const base = { lkp: { e: 0, n: 0 }, hours: 1, object: 'piw', windKn: 20, windFrom: 270, visNm: 10 };
  const ss = planSearch({ ...base, pattern: 'SS' });
  const d = driftDatum({ lkp: base.lkp, hours: 1, object: 'piw', windKn: 20, windFrom: 270 });
  near(ss.drift.datum.e, d.datum.e, 1e-9, 'datum');
  near(ss.E, probableError(d), 1e-12, 'E');
  near(ss.spacing.S, 0.3, 1e-12, 'S: 0.6 × 0.5');
  assert.deepEqual(ss.waypoints[0], { e: ss.drift.datum.e, n: ss.drift.datum.n, name: 'CSP' });
  near(brg(ss.waypoints[0], ss.waypoints[1]), 270, 1e-6, 'first leg into the wind');
  const legs = ss.waypoints.slice(1).reduce((s, p, i) => s + dist(ss.waypoints[i], p), 0) / NM;
  near(ss.lengthNm, legs, 1e-9, 'track length');
  // VS through the datum at the radius asked for; PS from the corner nearest her.
  const vs = planSearch({ ...base, pattern: 'VS', vsRadiusNm: 3 });
  near(dist(vs.waypoints[0], vs.waypoints[1]), 3 * NM, 1e-6, 'VS radius');
  // (A person in the water 3 h on: tracks 0.3 NM apart across an area wider than that.)
  const ps = planSearch({ ...base, hours: 3, pattern: 'PS', from: { e: -20 * NM, n: 0 } });
  assert.ok(ps.waypoints.length >= 4, `${ps.waypoints.length} waypoints, ${ps.area.widthNm} NM wide`);
  const c = ps.area.centre;
  assert.ok(ps.waypoints[0].e < c.e, 'the CSP on her side');
  // In thick fog the table goes to nothing: legs no closer than the guide's.
  assert.equal(planSearch({ ...base, visNm: 0.1 }).spacing.S, SAR_GUIDE.minSpacingNm);
  assert.throws(() => planSearch({ ...base, pattern: 'XX' }), /unknown search pattern/);
  assert.deepEqual(Object.keys(SAR_PATTERNS), ['SS', 'VS', 'PS']);
});

test('SAR OSC: the area cut among the ships along its length, each sub-area swept the long way, ships kept from crossing', async () => {
  const { encodeSarPlan, decodeSarPlan } = await import('../js/net/codec.js');
  const area = { centre: { e: 1000, n: 2000 }, axis: 90, lengthNm: 3, widthNm: 1.2 };
  const subs = splitArea(area, 3);
  assert.equal(subs.length, 3);
  // Each 1 × 1.2 NM: its long side across the area's (axis turned 90°).
  for (const s of subs) { assert.equal(s.axis, 180); near(s.lengthNm, 1.2, 1e-9, 'L'); near(s.widthNm, 1, 1e-9, 'W'); assert.equal(s.corners.length, 4); }
  near(subs[0].centre.e, 1000 - 1852, 1e-6, 'west'); near(subs[2].centre.e, 1000 + 1852, 1e-6, 'east');
  near(subs.reduce((a, s) => a + s.lengthNm * s.widthNm, 0), 3 * 1.2, 1e-9, 'area kept');
  // Two: each 1.5 × 1.2, along the area's own axis.
  assert.ok(splitArea(area, 2).every((s) => s.axis === 90 && Math.abs(s.lengthNm - 1.5) < 1e-9));
  // The westmost ship gets the west sub-area.
  const order = assignSearch(area, [{ id: -11, e: 9000, n: 0 }, { id: -10, e: -9000, n: 0 }, { id: -12, e: 0, n: 0 }]);
  assert.deepEqual(order.map((x) => x.id), [-10, -12, -11]);
  const sweep = parallelSweep({ area: order[0].area, spacingM: 0.25 * 1852 });
  assert.equal(sweep.length, 8);
  // On the wire, and what it will not take.
  const m = decodeSarPlan(JSON.parse(JSON.stringify(encodeSarPlan({ area, spacingM: 463, object: 'raft-ballast', ids: [-10, -12, -11], osc: -10, no: 2 }))));
  assert.deepEqual(m, { area: { centre: { e: 1000, n: 2000 }, axis: 90, lengthNm: 3, widthNm: 1.2 }, spacingM: 463, object: 'raft-ballast', ids: [-10, -12, -11], osc: -10, no: 2 });
  const bad = (x) => decodeSarPlan({ ...encodeSarPlan({ area, spacingM: 463, object: 'piw', ids: [-10] }), ...x });
  assert.ok(decodeSarPlan(encodeSarPlan({ area, spacingM: 463, object: 'piw', ids: [-10] })));
  for (const x of [{ a: [] }, { a: [-10, -10] }, { a: [5] }, { s: 10 }, { o: '<b>' }, { x: 3600 }, { c: [1, 2, 3] }, { osc: 7 }]) assert.equal(bad(x), null, JSON.stringify(x));
});
